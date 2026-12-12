//! 桶の中のセグメントを合流させる（コンパクション）。
//!
//! 取り込みは桶にセグメントを積み増していくので、放っておくと
//! 1つの桶に何本も溜まって二分探索が本数ぶん走る。合流すると本数が減る。
//!
//! **持っているのは合流の手順（合流の順序と生存判定）と、取り込みのたびにどこまで合流させるかの規則。**
//!
//! | 呼び出し側 | いつ |
//! | --- | --- |
//! | `store/snapshot.rs` の `with_files` | 桶にセグメントを1本積むたび、[`fold_tail`] で末尾の大きさの近いものだけ |
//! | `cache/format.rs` の `compact_all_buckets` | チェックポイントを書くたび、**全桶を1本に**。選ぶ余地が無い —— blob は桶ごとに1本の昇順で、崩れていれば `encode_all` が書くのを拒む |

use std::{cmp::Ordering, collections::BinaryHeap};

use crate::search::position::position_key::PositionKey;
use crate::search::store::file_table::FileTable;
use crate::search::store::segment::{Segment, SegmentArc};
use crate::search::types::Occurrence;
use std::sync::Arc;

/// 桶の中で隣り合うセグメントの大きさの比の下限。**前の1本は後ろの1本のこれ倍より大きい。**
///
/// この並びを保つので、桶の本数は行数の対数に収まる（[`fold_tail`]）。
pub(super) const SIZE_RATIO: usize = 2;

/// 合流中の、1つの入力セグメントの先頭。
///
/// **鍵の並びは `PositionKey` の `Ord` に任せる。** ここで組み直すと、
/// 並べる側（`store/bucket.rs`）と食い違ったときにコンパクションの結果の順序が黙って壊れる。
///
/// **同じ鍵が並んだときの尾は `(file_id, node_id)`。** セグメントの番号を
/// 尾にすると、同じ中身でも桶の割れ方でコンパクションの結果の並びが変わる。
/// 引く側（`store/snapshot.rs` の `search_occurrences_by_key`）が
/// 同じ順を約束しているので、コンパクションする側もそれに合わせる。
#[derive(Clone, Copy)]
struct KeyHead {
    key: PositionKey,
    occ: Occurrence,
    seg: usize,
    idx: usize,
}

impl Ord for KeyHead {
    fn cmp(&self, other: &Self) -> Ordering {
        // `BinaryHeap` は最大ヒープなので、最小を取り出すために反転する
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

/// 桶の全セグメントを合流させ、**生きている出現だけ**を鍵の昇順で返す。
///
/// **入力はどれも鍵の昇順**（`Segment::new_sorted` の前提）なので、
/// ここは合流で順序を作れる。引く側と違うのはそこ ——
/// あちらは同じ鍵の区間の中を並べ替えたいので、合流では作れない。
///
/// 死んだ出現（削除された棋譜・世代の上がった棋譜）はここで消える。
/// **合流に巻き込まれるまで消えない**ので、大きい古いセグメントの中の死んだ出現は、
/// 次の起動で復元するまで検索のたびに `is_occ_alive` で弾かれ続ける
/// （チェックポイントが全桶を1本にするのは blob の中だけで、メモリの索引は動かさない）。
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

/// 2本だけの [`compact_bucket_entries`]。並びと生存判定は同じで、ヒープを通さない。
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

/// [`compact_bucket_entries`] を1本のセグメントに詰め替える。1件も残らなければ `None`。
fn compact_bucket(segs: &[SegmentArc], ft: &FileTable) -> Option<Segment> {
    let entries = compact_bucket_entries(segs, ft);
    if entries.is_empty() {
        return None;
    }
    Some(Segment::new_sorted(entries))
}

/// 桶の末尾の2本を、**前の1本が後ろの1本の [`SIZE_RATIO`] 倍より大きくなるまで**合流させる。
///
/// 桶に1本積んだ直後に呼ぶ。積む前の桶がこの並びを満たしていれば、
/// 呼んだ後も満たす —— 合流が起きるのは末尾だけなので、それより前の組は動かない。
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

    /// **同じ鍵の並びが、桶の割れ方で変わらないこと。**
    ///
    /// 尾をセグメントの番号にすると、同じ中身でも積んだ順で結果が変わる。
    /// 引く側（`store/snapshot.rs`）が `(file_id, node_id)` 昇順を約束しているので、
    /// コンパクションの結果もその順でないと、コンパクションの前と後で並びが変わる。
    ///
    /// 題材は**セグメントの番号と `file_id` が逆**になるように積む。
    /// 揃えて積むと、尾をどちらにしても同じ結果になって変異が生き残る。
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

    /// **死んだ出現はコンパクションのときに消える。**
    #[test]
    fn a_dead_occurrence_is_dropped_when_the_bucket_is_folded() {
        let k = key_of(1);
        let segs = [seg(vec![(k, occ_of(1, 0)), (k, occ_of(2, 0))])];

        // file 2 はファイル表に無い = 死んでいる
        let got = compact_bucket_entries(&segs, &alive_of(&[1]));

        assert_eq!(got.len(), 1, "死んだ出現が残っている");
        assert_eq!(got[0].1.file_id, 1);
    }

    /// **1件も生きていない桶は `None`。**
    ///
    /// `Some(空のセグメント)` を返すと、桶に空の1本が積まれ続ける。
    #[test]
    fn a_bucket_with_nothing_alive_folds_to_nothing() {
        let segs = [seg(vec![(key_of(1), occ_of(9, 0))])];
        assert!(compact_bucket(&segs, &alive_of(&[1])).is_none());
    }

    /// **鍵をまたいだ並びは昇順。**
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

    /// 前の1本が後ろの1本の `SIZE_RATIO` 倍より大きければ、合流させない。
    ///
    /// 境界を両側から見る。ちょうど `SIZE_RATIO` 倍は合流させる側。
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

    /// 合流は、それより前の組が並びを満たすまで続く。死んだ出現はそこで消える。
    ///
    /// 末尾の2本だけを1回合流させて止めると、合流した1本が前の1本より大きいまま残る。
    #[test]
    fn folding_keeps_going_up_the_bucket_and_drops_the_dead() {
        let rows = |n: u64, file_id: u32| -> SegmentArc {
            seg((0..n).map(|i| (key_of(i), occ_of(file_id, 0))).collect())
        };
        // file 9 は死んでいる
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

    /// 2本だけの合流も、同じ鍵の並びを出現で決め、死んだ出現を落とす。
    ///
    /// 2本のときはヒープを通らない別の道なので、3本の題材だけでは見えない。
    /// 後ろのセグメントに小さい `file_id` を置く —— 前を先に出すと逆になる。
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
