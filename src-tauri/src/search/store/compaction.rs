//! 1つのバケットの複数のセグメントを、1つに結合する処理。結合の順序と、結合する時機を隠蔽する。

use std::{cmp::Ordering, collections::BinaryHeap};

use crate::search::position::position_key::PositionKey;
use crate::search::store::file_table::FileTable;
use crate::search::store::segment::{Segment, SegmentArc};
use crate::search::types::Occurrence;
use std::sync::Arc;

/// 1つのバケットの、隣り合うセグメントの件数の比の下限。`fold_tail` が、この比を超えるまで結合する。
pub(super) const SIZE_RATIO: usize = 2;

#[derive(Clone, Copy)]
struct KeyHead {
    key: PositionKey,
    occ: Occurrence,
    seg: usize,
    idx: usize,
}

impl Ord for KeyHead {
    fn cmp(&self, other: &Self) -> Ordering {
        (other.key, other.occ.file_id, other.occ.node_id).cmp(&(
            self.key,
            self.occ.file_id,
            self.occ.node_id,
        ))
    }
}

impl PartialOrd for KeyHead {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for KeyHead {
    fn eq(&self, other: &Self) -> bool {
        (self.key, self.occ.file_id, self.occ.node_id)
            == (other.key, other.occ.file_id, other.occ.node_id)
    }
}

impl Eq for KeyHead {}

/// `segs` の全部の出現を結合して、`PositionKey`、`file_id`、`node_id` の昇順で返す。
///
/// 削除済みの棋譜の出現と、世代が古い出現は含めない。`segs` は変更しない。
pub(in crate::search) fn compact_bucket_entries(
    segs: &[SegmentArc],
    ft: &FileTable,
) -> Vec<(PositionKey, Occurrence)> {
    if let [a, b] = segs {
        return merge_two(a, b, ft);
    }
    let mut heap = BinaryHeap::<KeyHead>::with_capacity(segs.len());
    let push_at = |heap: &mut BinaryHeap<KeyHead>, si: usize, idx: usize| {
        let seg: &SegmentArc = &segs[si];
        if idx < seg.len() {
            heap.push(KeyHead {
                key: seg.key_at(idx),
                occ: seg.occ_at(idx),
                seg: si,
                idx,
            });
        }
    };

    for si in 0..segs.len() {
        push_at(&mut heap, si, 0);
    }

    let mut out = Vec::with_capacity(segs.iter().map(|s| s.len()).sum());
    while let Some(item) = heap.pop() {
        if ft.is_occ_alive(item.occ.file_id, item.occ.r#gen) {
            out.push((item.key, item.occ));
        }
        push_at(&mut heap, item.seg, item.idx + 1);
    }
    out
}

fn merge_two(a: &Segment, b: &Segment, ft: &FileTable) -> Vec<(PositionKey, Occurrence)> {
    let order = |seg: &Segment, i: usize| {
        let occ = seg.occ_at(i);
        (seg.key_at(i), occ.file_id, occ.node_id)
    };
    let mut out = Vec::with_capacity(a.len() + b.len());
    let mut keep = |seg: &Segment, i: usize| {
        let occ = seg.occ_at(i);
        if ft.is_occ_alive(occ.file_id, occ.r#gen) {
            out.push((seg.key_at(i), occ));
        }
    };
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        if order(b, j) < order(a, i) {
            keep(b, j);
            j += 1;
        } else {
            keep(a, i);
            i += 1;
        }
    }
    (i..a.len()).for_each(|i| keep(a, i));
    (j..b.len()).for_each(|j| keep(b, j));
    out
}

fn compact_bucket(segs: &[SegmentArc], ft: &FileTable) -> Option<Segment> {
    let entries = compact_bucket_entries(segs, ft);
    if entries.is_empty() {
        return None;
    }
    Some(Segment::new_sorted(entries))
}

/// 末尾の2つのセグメントを、前のセグメントの件数が、後のセグメントの件数の `SIZE_RATIO` 倍を超えるまで結合する。
///
/// `segs` の末尾にセグメントを1つ追加するたびに呼び出すと、セグメントの数は、件数の対数に比例する数以下になる。
/// 結合するセグメントにある、削除済みの棋譜の出現と、世代が古い出現は削除する。
pub(super) fn fold_tail(segs: &mut Vec<SegmentArc>, ft: &FileTable) {
    while let [.., prev, last] = segs.as_slice() {
        if prev.len() > last.len() * SIZE_RATIO {
            return;
        }
        let at = segs.len() - 2;
        let merged = compact_bucket(&segs[at..], ft);
        segs.truncate(at);
        segs.extend(merged.map(Arc::new));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::fixtures::{alive_of, key_of, occ_of};

    fn seg(entries: Vec<(PositionKey, Occurrence)>) -> SegmentArc {
        Arc::new(Segment::new_sorted(entries))
    }

    #[test]
    fn the_tie_break_is_decided_by_the_occurrence_not_by_the_segment() {
        let k = key_of(1);
        let segs = [
            seg(vec![(k, occ_of(3, 0))]),
            seg(vec![(k, occ_of(1, 0))]),
            seg(vec![(k, occ_of(2, 0))]),
        ];

        let got: Vec<u32> = compact_bucket_entries(&segs, &alive_of(&[1, 2, 3]))
            .iter()
            .map(|(_, o)| o.file_id)
            .collect();

        assert_eq!(got, vec![1, 2, 3], "積んだ順が結果に出ている");
    }

    #[test]
    fn a_dead_occurrence_is_dropped_when_the_bucket_is_folded() {
        let k = key_of(1);
        let segs = [seg(vec![(k, occ_of(1, 0)), (k, occ_of(2, 0))])];

        let got = compact_bucket_entries(&segs, &alive_of(&[1]));

        assert_eq!(got.len(), 1, "死んだ出現が残っている");
        assert_eq!(got[0].1.file_id, 1);
    }

    #[test]
    fn a_bucket_with_nothing_alive_folds_to_nothing() {
        let segs = [seg(vec![(key_of(1), occ_of(9, 0))])];
        assert!(compact_bucket(&segs, &alive_of(&[1])).is_none());
    }

    #[test]
    fn keys_come_out_in_ascending_order() {
        let segs = [
            seg(vec![(key_of(1), occ_of(1, 0)), (key_of(5), occ_of(1, 1))]),
            seg(vec![(key_of(3), occ_of(2, 0))]),
        ];

        let got: Vec<u64> = compact_bucket_entries(&segs, &alive_of(&[1, 2]))
            .iter()
            .map(|(k, _)| k.z0)
            .collect();

        assert_eq!(got, vec![1, 3, 5]);
    }

    #[test]
    fn the_tail_is_folded_only_while_it_is_not_small_enough() {
        let rows = |n: u64, file_id: u32| -> SegmentArc {
            seg((0..n).map(|i| (key_of(i), occ_of(file_id, 0))).collect())
        };
        let ft = alive_of(&[1, 2]);

        let mut kept = vec![rows(SIZE_RATIO as u64 + 1, 1), rows(1, 2)];
        fold_tail(&mut kept, &ft);
        assert_eq!(kept.len(), 2, "十分に小さい末尾まで合流させている");

        let mut folded = vec![rows(SIZE_RATIO as u64, 1), rows(1, 2)];
        fold_tail(&mut folded, &ft);
        assert_eq!(folded.len(), 1, "ちょうど比の大きさで合流させていない");
        assert_eq!(folded[0].len(), SIZE_RATIO + 1, "合流で行が消えた");
    }

    #[test]
    fn folding_keeps_going_up_the_bucket_and_drops_the_dead() {
        let rows = |n: u64, file_id: u32| -> SegmentArc {
            seg((0..n).map(|i| (key_of(i), occ_of(file_id, 0))).collect())
        };
        let ft = alive_of(&[1, 2, 3]);

        let mut segs = vec![rows(4, 1), rows(2, 9), rows(1, 2), rows(1, 3)];
        fold_tail(&mut segs, &ft);

        let sizes: Vec<usize> = segs.iter().map(|s| s.len()).collect();
        assert_eq!(
            sizes,
            vec![6],
            "前の組まで合流させていない、または死んだ出現が残った"
        );
    }

    #[test]
    fn merging_two_segments_orders_ties_by_the_occurrence_and_drops_the_dead() {
        let k = key_of(1);
        let segs = [
            seg(vec![(k, occ_of(3, 0)), (key_of(2), occ_of(9, 0))]),
            seg(vec![(k, occ_of(1, 0)), (k, occ_of(1, 4))]),
        ];

        let got: Vec<(u64, u32, u32)> = compact_bucket_entries(&segs, &alive_of(&[1, 3]))
            .iter()
            .map(|(k, o)| (k.z0, o.file_id, o.node_id))
            .collect();

        assert_eq!(got, vec![(1, 1, 0), (1, 1, 4), (1, 3, 0)]);
    }
}
