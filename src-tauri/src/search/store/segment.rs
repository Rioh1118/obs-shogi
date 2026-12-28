//! 局面のキーで検索できる、変更しない一覧。列ごとの配置と二分探索を隠蔽する。

use std::sync::Arc;

use crate::search::position::position_key::PositionKey;
use crate::search::types::Occurrence;

pub type SegmentArc = Arc<Segment>;

/// `PositionKey` の昇順に並べた、キーと出現の一覧。作成した後は変更しない。
#[derive(Debug, Default)]
pub struct Segment {
    z0: Vec<u64>,
    z1: Vec<u64>,
    file_ids: Vec<u32>,
    gens: Vec<u32>,
    node_ids: Vec<u32>,
}

impl Segment {
    /// `entries` からセグメントを作成する。`entries` は `PositionKey` の昇順である必要がある。
    ///
    /// 並べ替えない。昇順ではない場合は、リリースビルドではエラーにならないで、`range_by_key` が一致するキーを返さない。
    ///
    /// # パニック
    ///
    /// デバッグビルドで、`entries` が昇順ではない場合にパニックする。
    pub fn new_sorted(entries: Vec<(PositionKey, Occurrence)>) -> Self {
        debug_assert!(
            entries.windows(2).all(|w| w[0].0 <= w[1].0),
            "鍵の昇順でない entries を Segment に詰めようとしている"
        );
        let n = entries.len();
        let mut z0 = Vec::with_capacity(n);
        let mut z1 = Vec::with_capacity(n);
        let mut file_ids = Vec::with_capacity(n);
        let mut gens = Vec::with_capacity(n);
        let mut node_ids = Vec::with_capacity(n);

        for (k, occ) in entries {
            z0.push(k.z0);
            z1.push(k.z1);
            file_ids.push(occ.file_id);
            gens.push(occ.gen);
            node_ids.push(occ.node_id);
        }

        Self {
            z0,
            z1,
            file_ids,
            gens,
            node_ids,
        }
    }
    pub(in crate::search) fn with_capacity(n: usize) -> Self {
        Self {
            z0: Vec::with_capacity(n),
            z1: Vec::with_capacity(n),
            file_ids: Vec::with_capacity(n),
            gens: Vec::with_capacity(n),
            node_ids: Vec::with_capacity(n),
        }
    }

    /// 末尾に1件を追加する。`key` は、追加済みの最後のキー以上である必要がある。リリースビルドでは検査しない。
    ///
    /// # パニック
    ///
    /// デバッグビルドで、`key` が最後のキーより小さい場合にパニックする。
    pub(in crate::search) fn push_sorted(&mut self, key: PositionKey, occ: Occurrence) {
        debug_assert!(
            self.is_empty() || self.key_at(self.len() - 1) <= key,
            "鍵の昇順でない行を Segment に足そうとしている"
        );
        self.z0.push(key.z0);
        self.z1.push(key.z1);
        self.file_ids.push(occ.file_id);
        self.gens.push(occ.r#gen);
        self.node_ids.push(occ.node_id);
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.z0.is_empty()
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.z0.len()
    }

    #[inline]
    fn cmp_at(&self, idx: usize, key: PositionKey) -> std::cmp::Ordering {
        PositionKey {
            z0: self.z0[idx],
            z1: self.z1[idx],
        }
        .cmp(&key)
    }

    fn lower_bound(&self, key: PositionKey) -> usize {
        let mut lo = 0usize;
        let mut hi = self.z0.len();
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            if self.cmp_at(mid, key).is_lt() {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        lo
    }

    fn upper_bound(&self, key: PositionKey) -> usize {
        let mut lo = 0usize;
        let mut hi = self.z0.len();
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            if self.cmp_at(mid, key).is_gt() {
                hi = mid;
            } else {
                lo = mid + 1;
            }
        }
        lo
    }

    /// `key` と等しいキーの範囲を、開始の添字と、終了の次の添字で返す。一致するキーがない場合は、2つの値が等しい。
    pub(super) fn range_by_key(&self, key: PositionKey) -> (usize, usize) {
        let lo = self.lower_bound(key);
        if lo >= self.z0.len() || self.cmp_at(lo, key).is_ne() {
            return (lo, lo);
        }
        let hi = self.upper_bound(key);
        (lo, hi)
    }

    /// `idx` の出現を返す。
    ///
    /// # パニック
    ///
    /// `idx` が `len` 以上の場合にパニックする。
    #[inline]
    pub(super) fn occ_at(&self, idx: usize) -> Occurrence {
        Occurrence {
            file_id: self.file_ids[idx],
            gen: self.gens[idx],
            node_id: self.node_ids[idx],
        }
    }

    /// `idx` のキーを返す。
    ///
    /// # パニック
    ///
    /// `idx` が `len` 以上の場合にパニックする。
    #[inline]
    pub(super) fn key_at(&self, idx: usize) -> PositionKey {
        PositionKey {
            z0: self.z0[idx],
            z1: self.z1[idx],
        }
    }

    /// キーの昇順に、全部のキーと出現を返す。
    pub fn iter_entries(&self) -> impl Iterator<Item = (PositionKey, Occurrence)> + '_ {
        (0..self.z0.len()).map(|i| (self.key_at(i), self.occ_at(i)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::bucket::bucketize_entries;
    use crate::search::store::fixtures::occ_of;

    #[test]
    fn every_key_that_was_sorted_in_can_be_found_again() {
        let b1 = 0x11u64 << 56;
        let b2 = 0x22u64 << 56;
        let entries: Vec<(PositionKey, Occurrence)> = vec![
            (
                PositionKey {
                    z0: b1 | 7,
                    z1: 300,
                },
                occ_of(1, 0),
            ),
            (
                PositionKey {
                    z0: b1 | 7,
                    z1: 100,
                },
                occ_of(1, 1),
            ),
            (
                PositionKey {
                    z0: b1 | 7,
                    z1: 200,
                },
                occ_of(1, 2),
            ),
            (
                PositionKey {
                    z0: b1 | 3,
                    z1: 999,
                },
                occ_of(1, 3),
            ),
            (PositionKey { z0: b2 | 9, z1: 0 }, occ_of(1, 4)),
        ];

        let segs: Vec<(usize, Segment)> = bucketize_entries(entries.clone())
            .into_iter()
            .enumerate()
            .filter(|(_, v)| !v.is_empty())
            .map(|(b, v)| (b, Segment::new_sorted(v)))
            .collect();
        assert_eq!(segs.len(), 2, "題材が1つの桶に固まっている");

        let seg_of = |key: PositionKey| {
            &segs
                .iter()
                .find(|(b, _)| *b == key.bucket() as usize)
                .unwrap_or_else(|| panic!("鍵の桶にセグメントが無い: {key:?}"))
                .1
        };

        for (key, o) in &entries {
            let seg = seg_of(*key);
            let (lo, hi) = seg.range_by_key(*key);
            assert!(lo < hi, "並べた鍵が引けない: {key:?}");

            let found: Vec<u32> = (lo..hi).map(|i| seg.occ_at(i).node_id).collect();
            assert!(
                found.contains(&o.node_id),
                "別の鍵の場所を指している: {key:?} → {found:?}"
            );
        }

        let absent = PositionKey {
            z0: b1 | 7,
            z1: 150,
        };
        let (lo, hi) = seg_of(absent).range_by_key(absent);
        assert_eq!(lo, hi, "入れていない鍵が引けた");
    }
}
