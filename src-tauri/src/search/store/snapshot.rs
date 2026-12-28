//! ある時点の索引の値と、次の値を作成する関数。
//!
//! 出現をセグメントに格納する方法と、削除した棋譜の出現を除外する方法を隠蔽する。
//! 入出力とロックを使用しない。共有する値の置き換えは `IndexStore` が実行する。

use std::sync::Arc;

use crate::search::position::position_key::PositionKey;
use crate::search::store::bucket::{
    empty_bucket_segments, empty_buckets, BucketSegments, FileBucketEntries,
};
use crate::search::store::compaction::fold_tail;
use crate::search::store::file_table::FileTable;
use crate::search::store::node_table::NodeTables;
use crate::search::store::segment::Segment;
use crate::search::types::{FileId, Occurrence};

/// 索引の内容を破棄する場合の、次の状態。
///
/// 空の索引を `IndexState::Ready` にできないように、`IndexState` とは別の型にしている。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restart {
    Restoring,
    Building,
}

impl From<Restart> for IndexState {
    fn from(at: Restart) -> Self {
        match at {
            Restart::Restoring => IndexState::Restoring,
            Restart::Building => IndexState::Building,
        }
    }
}

/// 索引の状態。画面に発行する状態は、`types::IndexState` である。
///
/// 検索は、`Ready` ではない場合に、結果が最新ではない可能性があることを発行する。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexState {
    /// ワークスペースを開く前。索引の内容がない
    Empty,
    /// キャッシュから復元している。索引の内容がない
    Restoring,
    /// 全件を構築している。書き込みが完了した棋譜だけを検索できる
    Building,
    /// 索引が最新である
    Ready,
    /// 差分を取り込んでいる。差分を適用する前の内容で検索できる
    Updating,
}

/// ある時点の索引。値を変更しないで、メソッドで次の値を作成する。
///
/// 複製のコストは、バケットの数とセグメントの数に比例する。棋譜の内容は複製しない。
#[derive(Debug, Clone)]
pub struct IndexSnapshot {
    pub state: IndexState,
    /// 索引を開き直した回数を表す番号。`IndexStore::restart` と `IndexStore::install_restored` だけが変更する。
    ///
    /// 実行中の処理は、開始した時点の値と比較して、別のワークスペースの索引に書き込まないようにする。
    pub epoch: u64,
    pub file_table: Arc<FileTable>,
    pub node_tables: Arc<NodeTables>,
    pub buckets: BucketSegments,
}

impl Default for IndexSnapshot {
    fn default() -> Self {
        Self {
            state: IndexState::Empty,
            epoch: 0,
            file_table: Arc::new(FileTable::default()),
            node_tables: Arc::new(NodeTables::default()),
            buckets: empty_bucket_segments(),
        }
    }
}

impl IndexSnapshot {
    /// 内容が空で、状態が `at` の索引を返す。
    pub(super) fn restarting(at: Restart, epoch: u64) -> Self {
        Self {
            state: at.into(),
            epoch,
            file_table: Arc::new(FileTable::default()),
            node_tables: Arc::new(NodeTables::default()),
            buckets: empty_bucket_segments(),
        }
    }

    /// 状態だけを置き換えた索引を返す。
    pub fn with_state(&self, state: IndexState) -> Self {
        Self {
            state,
            epoch: self.epoch,
            file_table: self.file_table.clone(),
            node_tables: self.node_tables.clone(),
            buckets: self.buckets.clone(),
        }
    }

    /// 復元した内容の索引を返す。状態は `Updating` である。
    pub(super) fn restored(
        file_table: FileTable,
        node_tables: NodeTables,
        buckets: BucketSegments,
        epoch: u64,
    ) -> Self {
        Self {
            state: IndexState::Updating,
            epoch,
            file_table: Arc::new(file_table),
            node_tables: Arc::new(node_tables),
            buckets,
        }
    }

    /// `items` の棋譜を追加した索引を返す。状態は変更しない。
    ///
    /// 登録済みの `FileId` の場合は、項目とノードの表を置き換える。前の内容の出現を検索の結果から除外するために、
    /// `FileEntry` には、登録済みの値より大きい世代を設定する。
    ///
    /// `items` が複数の場合は、まとめて1回で渡す。1回の呼び出しごとに、ファイルの表の全体を複製する。
    pub fn with_files(&self, items: Vec<FileBucketEntries>) -> Self {
        let mut file_table = (*self.file_table).clone();
        let mut node_tables = (*self.node_tables).clone();
        let mut incoming = empty_buckets();

        for (file_entry, nt, by_bucket) in items {
            node_tables.upsert(file_entry.file_id, nt);
            file_table.upsert(file_entry);

            for (to, from) in incoming.iter_mut().zip(by_bucket) {
                to.extend(from);
            }
        }

        let mut buckets = self.buckets.clone();
        for (segs, mut entries) in buckets.iter_mut().zip(incoming) {
            if entries.is_empty() {
                continue;
            }
            entries.sort_by_key(|(k, _)| *k);
            segs.push(Arc::new(Segment::new_sorted(entries)));
            fold_tail(segs, &file_table);
        }

        Self {
            state: self.state,
            epoch: self.epoch,
            file_table: Arc::new(file_table),
            node_tables: Arc::new(node_tables),
            buckets,
        }
    }

    /// `file_id` の棋譜を削除済みにした索引を返す。複数の棋譜の場合は `with_tombstones` を使用する。
    pub fn with_tombstone(&self, file_id: FileId) -> Self {
        self.with_tombstones(&[file_id])
    }

    /// `file_ids` の棋譜を削除済みにした索引を返す。1回の呼び出しで、ファイルの表の全体を1回複製する。
    ///
    /// 出現とノードの表は索引に残るが、`search_occurrences_by_key` は、削除済みの棋譜の出現を返さない。
    pub fn with_tombstones(&self, file_ids: &[FileId]) -> Self {
        let mut file_table = (*self.file_table).clone();
        for &file_id in file_ids {
            file_table.tombstone(file_id);
        }

        Self {
            state: self.state,
            epoch: self.epoch,
            file_table: Arc::new(file_table),
            node_tables: self.node_tables.clone(),
            buckets: self.buckets.clone(),
        }
    }

    /// `key` と一致する出現を、`file_id`、世代、`node_id` の昇順で返す。
    ///
    /// 削除済みの棋譜の出現と、世代が古い出現は含めない。順序は、棋譜を追加した順序に影響されない。
    pub fn search_occurrences_by_key(&self, key: PositionKey) -> Vec<Occurrence> {
        let segs = &self.buckets[key.bucket() as usize];

        let mut out: Vec<Occurrence> = Vec::new();
        for seg in segs {
            let (lo, hi) = seg.range_by_key(key);
            out.reserve(hi - lo);
            for i in lo..hi {
                let occ = seg.occ_at(i);
                if self.file_table.is_occ_alive(occ.file_id, occ.r#gen) {
                    out.push(occ);
                }
            }
        }

        out.sort_unstable_by_key(|o| (o.file_id, o.r#gen, o.node_id));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::compaction::SIZE_RATIO;
    use crate::search::store::fixtures::*;

    #[test]
    fn with_files_adds_to_what_is_already_there() {
        let k = key_of(0x1100_0000_0000_0001);
        let snap = IndexSnapshot::default()
            .with_files(vec![one_file(1, k, 0)])
            .with_files(vec![one_file(2, k, 0)]);

        let got: Vec<u32> = snap
            .search_occurrences_by_key(k)
            .iter()
            .map(|o| o.file_id)
            .collect();

        assert_eq!(got, vec![1, 2], "先に入れたファイルが消えている");
        assert!(snap.node_tables.get(1).is_some(), "節表も残ること");
        assert!(snap.node_tables.get(2).is_some());
    }

    #[test]
    fn several_keys_in_one_bucket_are_ordered_by_the_maker() {
        let hi = key_of(0x7700_0000_0000_0009);
        let lo = key_of(0x7700_0000_0000_0001);

        let snap = IndexSnapshot::default().with_files(vec![file_with(1, &[(hi, 1), (lo, 0)])]);

        assert_eq!(snap.search_occurrences_by_key(lo).len(), 1);
        assert_eq!(snap.search_occurrences_by_key(hi).len(), 1);
        assert_eq!(
            snap.search_occurrences_by_key(lo)[0].node_id,
            0,
            "鍵と出現の対応がずれている"
        );
    }

    #[test]
    fn files_given_together_go_into_one_segment_per_bucket() {
        let keys = [
            key_of(0x2200_0000_0000_0003),
            key_of(0x2200_0000_0000_0002),
            key_of(0x2200_0000_0000_0001),
        ];
        let b = keys[0].bucket() as usize;

        let snap = IndexSnapshot::default().with_files(vec![
            one_file(1, keys[0], 0),
            one_file(2, keys[1], 0),
            one_file(3, keys[2], 0),
        ]);

        assert_eq!(snap.buckets[b].len(), 1, "棋譜ごとにセグメントを積んでいる");
        for (want, k) in [1, 2, 3].into_iter().zip(keys) {
            let got: Vec<u32> = snap
                .search_occurrences_by_key(k)
                .iter()
                .map(|o| o.file_id)
                .collect();
            assert_eq!(got, vec![want], "鍵と棋譜の対応がずれている");
        }
    }

    #[test]
    fn a_bucket_keeps_its_segments_shrinking_by_the_ratio() {
        let k = key_of(0x2200_0000_0000_0001);
        let b = k.bucket() as usize;
        const FILES: u32 = 1_000;

        let mut snap = IndexSnapshot::default();
        for id in 1..=FILES {
            snap = snap.with_files(vec![one_file(id, k, 0)]);
            let sizes: Vec<usize> = snap.buckets[b].iter().map(|s| s.len()).collect();
            assert!(
                sizes.windows(2).all(|w| w[0] > w[1] * SIZE_RATIO),
                "{id} 局目で大きさの並びが崩れた: {sizes:?}"
            );
        }

        assert!(
            snap.buckets[b].len() <= 11,
            "本数が対数に収まっていない: {}",
            snap.buckets[b].len()
        );
        assert_eq!(
            snap.search_occurrences_by_key(k).len(),
            FILES as usize,
            "合流したときに出現が消えた"
        );
    }

    #[test]
    fn a_tombstone_hides_the_hits_but_keeps_the_tables() {
        let k = key_of(0x3300_0000_0000_0001);
        let b = k.bucket() as usize;
        let snap = IndexSnapshot::default().with_files(vec![one_file(1, k, 0), one_file(2, k, 0)]);
        let segments_before = snap.buckets[b].len();

        let after = snap.with_tombstone(1);

        let got: Vec<u32> = after
            .search_occurrences_by_key(k)
            .iter()
            .map(|o| o.file_id)
            .collect();
        assert_eq!(got, vec![2], "墓標を立てた棋譜のヒットが残っている");
        assert_eq!(
            after.buckets[b].len(),
            segments_before,
            "桶から消してしまっている"
        );
        assert!(
            after.node_tables.get(1).is_some(),
            "節表まで落としてしまっている"
        );
    }

    #[test]
    fn tombstoning_many_at_once_matches_doing_them_one_at_a_time() {
        let k = key_of(0x3300_0000_0000_0001);
        let b = k.bucket() as usize;
        let snap = IndexSnapshot::default().with_files(vec![
            one_file(1, k, 0),
            one_file(2, k, 0),
            one_file(3, k, 0),
        ]);
        let segments_before = snap.buckets[b].len();

        let at_once = snap.with_tombstones(&[1, 3]);
        let one_by_one = snap.with_tombstone(1).with_tombstone(3);

        let alive = |s: &IndexSnapshot| -> Vec<u32> {
            s.search_occurrences_by_key(k)
                .iter()
                .map(|o| o.file_id)
                .collect()
        };
        assert_eq!(alive(&at_once), vec![2], "まとめて渡した分が落ちていない");
        assert_eq!(
            alive(&at_once),
            alive(&one_by_one),
            "まとめて渡すと1件ずつと結果が違う"
        );
        assert_eq!(
            at_once.buckets[b].len(),
            segments_before,
            "桶から消してしまっている"
        );
        assert!(
            at_once.node_tables.get(1).is_some(),
            "節表まで落としてしまっている"
        );
    }

    #[test]
    fn tombstoning_nothing_keeps_every_hit() {
        let k = key_of(0x3300_0000_0000_0001);
        let snap = IndexSnapshot::default().with_files(vec![one_file(1, k, 0), one_file(2, k, 0)]);

        let after = snap.with_tombstones(&[]);

        let got: Vec<u32> = after
            .search_occurrences_by_key(k)
            .iter()
            .map(|o| o.file_id)
            .collect();
        assert_eq!(got, vec![1, 2], "何も渡していないのにヒットが減っている");
    }

    #[test]
    fn with_state_leaves_everything_else_alone() {
        let k = key_of(0x4400_0000_0000_0001);
        let snap = IndexSnapshot::default().with_files(vec![one_file(1, k, 0)]);

        let ready = snap.with_state(IndexState::Ready);

        assert_eq!(ready.state, IndexState::Ready);
        assert_eq!(ready.search_occurrences_by_key(k).len(), 1);
        assert!(ready.node_tables.get(1).is_some());
    }

    #[test]
    fn restarting_starts_from_an_empty_index() {
        let k = key_of(0x5500_0000_0000_0001);

        for (at, want) in [
            (Restart::Restoring, IndexState::Restoring),
            (Restart::Building, IndexState::Building),
        ] {
            let fresh = IndexSnapshot::restarting(at, 1);
            assert!(fresh.search_occurrences_by_key(k).is_empty());
            assert!(fresh.node_tables.get(1).is_none());
            assert_eq!(fresh.state, want, "{at:?} が別の状態を名乗っている");
        }
    }

    #[test]
    fn the_order_of_a_hit_list_does_not_depend_on_how_the_bucket_is_split() {
        let key = PositionKey { z0: 1, z1: 1 };
        let ft = alive_of(&[1, 2, 3, 4]);

        let one = Segment::new_sorted(vec![
            (key, occ_of(4, 0)),
            (key, occ_of(3, 0)),
            (key, occ_of(2, 0)),
            (key, occ_of(1, 0)),
        ]);
        let mut buckets = empty_bucket_segments();
        buckets[key.bucket() as usize] = vec![Arc::new(one)];
        let snap1 = IndexSnapshot {
            state: IndexState::Ready,
            epoch: 0,
            file_table: Arc::new(ft.clone()),
            node_tables: Arc::new(NodeTables::default()),
            buckets,
        };
        let got1: Vec<u32> = snap1
            .search_occurrences_by_key(key)
            .iter()
            .map(|o| o.file_id)
            .collect();

        let a = Segment::new_sorted(vec![(key, occ_of(4, 0)), (key, occ_of(3, 0))]);
        let b = Segment::new_sorted(vec![(key, occ_of(2, 0)), (key, occ_of(1, 0))]);
        let mut buckets = empty_bucket_segments();
        buckets[key.bucket() as usize] = vec![Arc::new(a), Arc::new(b)];
        let snap2 = IndexSnapshot {
            state: IndexState::Ready,
            epoch: 0,
            file_table: Arc::new(ft),
            node_tables: Arc::new(NodeTables::default()),
            buckets,
        };
        let got2: Vec<u32> = snap2
            .search_occurrences_by_key(key)
            .iter()
            .map(|o| o.file_id)
            .collect();

        assert_eq!(got2, vec![1, 2, 3, 4], "2本のとき file_id 昇順でない");
        assert_eq!(got1, got2, "本数で並びが変わる");
    }
}
