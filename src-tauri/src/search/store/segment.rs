//! 局面のキーで検索できる、変更しない一覧と、その結合。二分探索と、結合の順序を隠蔽する。

use crate::search::position::position_key::PositionKey;
use crate::search::store::file_table::FileTable;
use crate::search::types::{FileId, NodeId, Occurrence};

/// `PositionKey` の昇順に並べた、キーと出現の一覧。
#[derive(Debug, Default)]
pub struct Segment {
    keys: Vec<PositionKey>,
    occurrences: Vec<Occurrence>,
}

impl Segment {
    /// `len` 件を追加する領域を確保した、空の一覧を返す。
    pub fn with_capacity(len: usize) -> Self {
        Self {
            keys: Vec::with_capacity(len),
            occurrences: Vec::with_capacity(len),
        }
    }

    /// 末尾に1件を追加する。`key` は、追加済みの最後のキー以上である必要がある。
    ///
    /// リリースビルドでは検査しない。昇順ではない場合は、`find` が一致する出現を返さない。
    ///
    /// # パニック
    ///
    /// デバッグビルドで、`key` が最後のキーより小さい場合にパニックする。
    #[inline]
    pub fn push(&mut self, key: PositionKey, occ: Occurrence) {
        debug_assert!(
            self.keys.last().is_none_or(|last| *last <= key),
            "キーの昇順ではない出現を追加している"
        );
        self.keys.push(key);
        self.occurrences.push(occ);
    }

    /// 並べ替え済みの `entries` から一覧を作成する。条件とパニックは `push` と同じである。
    pub fn from_sorted(entries: &[(PositionKey, Occurrence)]) -> Self {
        let mut segment = Self::with_capacity(entries.len());
        for (key, occ) in entries {
            segment.push(*key, *occ);
        }
        segment
    }

    pub fn len(&self) -> usize {
        self.keys.len()
    }

    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    /// `key` と一致する全部の出現を返す。
    pub fn find(&self, key: PositionKey) -> &[Occurrence] {
        let start = self.keys.partition_point(|k| *k < key);
        let len = self.keys[start..].partition_point(|k| *k == key);
        &self.occurrences[start..start + len]
    }

    /// キーの昇順に、全部のキーと出現を返す。
    pub fn iter(&self) -> impl Iterator<Item = (PositionKey, Occurrence)> + '_ {
        self.keys
            .iter()
            .copied()
            .zip(self.occurrences.iter().copied())
    }

    /// 2つの一覧を、`order` の昇順の1つの一覧に結合する。
    ///
    /// 削除済みの棋譜の出現と、世代が古い出現は含めない。
    pub fn merge_live(&self, other: &Self, files: &FileTable) -> Self {
        let mut merged = Self::with_capacity(self.len() + other.len());
        let (mut a, mut b) = (self.iter().peekable(), other.iter().peekable());
        loop {
            let next = match (a.peek(), b.peek()) {
                (Some(x), Some(y)) if order(y) < order(x) => b.next(),
                (Some(_), _) => a.next(),
                (None, _) => b.next(),
            };
            match next {
                Some((key, occ)) if files.is_live(&occ) => merged.push(key, occ),
                Some(_) => {}
                None => return merged,
            }
        }
    }
}

/// 一覧の中の順序。棋譜を追加した順序に影響されない。
#[inline]
pub fn order((key, occ): &(PositionKey, Occurrence)) -> (PositionKey, FileId, NodeId) {
    (*key, occ.file_id, occ.node_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::fixtures::{key_of, live_files, occ_of};

    fn segment(entries: &[(PositionKey, Occurrence)]) -> Segment {
        Segment::from_sorted(entries)
    }

    fn found(segment: &Segment) -> Vec<(u64, u32, u32)> {
        segment
            .iter()
            .map(|(key, occ)| (key.z0, occ.file_id, occ.node_id))
            .collect()
    }

    #[test]
    fn only_the_occurrences_of_the_key_are_found() {
        let key = |z0, z1| PositionKey { z0, z1 };
        let entries = [
            (key(3, 999), occ_of(1, 0)),
            (key(7, 100), occ_of(1, 1)),
            (key(7, 200), occ_of(1, 2)),
            (key(7, 200), occ_of(2, 0)),
            (key(7, 300), occ_of(1, 3)),
        ];
        let segment = segment(&entries);

        for (key, _) in entries {
            let expected: Vec<Occurrence> = entries
                .iter()
                .filter(|(k, _)| *k == key)
                .map(|(_, occ)| *occ)
                .collect();
            assert_eq!(segment.find(key), expected, "{key:?}");
        }
        for absent in [key(0, 0), key(7, 150), key(9, 0)] {
            assert!(segment.find(absent).is_empty(), "入れていないキーが引けた");
        }
    }

    #[test]
    fn merging_orders_ties_by_the_occurrence_and_drops_the_dead() {
        let a = segment(&[(key_of(1), occ_of(3, 0)), (key_of(2), occ_of(9, 0))]);
        let b = segment(&[(key_of(1), occ_of(1, 0)), (key_of(1), occ_of(1, 4))]);

        for merged in [
            a.merge_live(&b, &live_files(&[1, 3])),
            b.merge_live(&a, &live_files(&[1, 3])),
        ] {
            assert_eq!(found(&merged), [(1, 1, 0), (1, 1, 4), (1, 3, 0)]);
        }
    }

    #[test]
    fn merged_keys_come_out_in_ascending_order() {
        let a = segment(&[(key_of(1), occ_of(1, 0)), (key_of(5), occ_of(1, 1))]);
        let b = segment(&[(key_of(3), occ_of(2, 0))]);

        let merged = a.merge_live(&b, &live_files(&[1, 2]));

        assert_eq!(found(&merged), [(1, 1, 0), (3, 2, 0), (5, 1, 1)]);
    }

    #[test]
    #[cfg(debug_assertions)]
    #[should_panic(expected = "昇順ではない")]
    fn an_unsorted_entry_is_refused() {
        segment(&[(key_of(9), occ_of(1, 0)), (key_of(1), occ_of(1, 1))]);
    }
}
