//! アプリの全体で共有する索引。値の置き換えのロックと、`epoch` の割り当てを隠蔽する。

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::search::store::bucket::BucketSegments;
use crate::search::store::file_table::FileTable;
use crate::search::store::node_table::NodeTables;
use crate::search::store::snapshot::{IndexSnapshot, Restart};
use crate::search::store::snapshot_cell::SnapshotCell;

/// 現在の索引を保持する値。複数のスレッドから、同時に読み取りと書き込みができる。
///
/// ワークスペースを開き直しても、実行中の構築と差分の取り込みは中断しない。
/// 実行中の処理は、開始した時点の `epoch` を保持して、`update_if_epoch` と `snapshot_if_epoch` を使用する。
#[derive(Debug, Default)]
pub struct IndexStore {
    cell: SnapshotCell<IndexSnapshot>,
    next_epoch: AtomicU64,
}

impl IndexStore {
    /// 現在の索引を返す。戻り値は、その後の書き込みの影響を受けない。
    pub fn snapshot(&self) -> Arc<IndexSnapshot> {
        self.cell.snapshot()
    }

    /// 現在の索引を、`f` の戻り値に置き換える。`epoch` を照合しない。
    ///
    /// ワークスペースが開き直される可能性がある処理では、`update_if_epoch` を使用する。
    /// `f` の実行中は、索引の読み取りがブロックする。`f` の中で `IndexStore` のメソッドを呼び出すと、デッドロックする。
    pub fn update(&self, f: impl FnOnce(&IndexSnapshot) -> IndexSnapshot) {
        self.cell.update(f);
    }

    /// 索引の `epoch` が引数と一致する場合に、現在の索引を返す。一致しない場合は `None` を返す。
    pub fn snapshot_if_epoch(&self, epoch: u64) -> Option<Arc<IndexSnapshot>> {
        let s = self.cell.snapshot();
        (s.epoch == epoch).then_some(s)
    }

    /// 索引を空にして、状態を `at` にする。新しい `epoch` を返す。
    ///
    /// 呼び出し側は戻り値を保持して、その後の書き込みに使用する。`snapshot` から取得すると、
    /// 取得する前に別の処理が開き直した場合に、別のワークスペースの `epoch` になる。
    pub fn restart(&self, at: Restart) -> u64 {
        let epoch = self.take_epoch();
        self.cell.replace(IndexSnapshot::restarting(at, epoch));
        epoch
    }

    /// 索引の `epoch` が引数と一致する場合だけ、現在の索引を `f` の戻り値に置き換える。置き換えた場合は `true` を返す。
    ///
    /// 一致しない場合は、`f` を実行しないで `false` を返す。索引は別の処理が開き直しているので、呼び出し側は処理を終了する。
    /// `f` の制約は `update` と同じである。
    pub fn update_if_epoch(
        &self,
        epoch: u64,
        f: impl FnOnce(&IndexSnapshot) -> IndexSnapshot,
    ) -> bool {
        self.cell
            .update_checked(|s| (s.epoch == epoch).then(|| f(s)))
    }

    fn take_epoch(&self) -> u64 {
        self.next_epoch.fetch_add(1, Ordering::Relaxed) + 1
    }

    /// 現在の索引を、復元した内容に置き換えて、状態を `Updating` にする。新しい `epoch` を返す。
    ///
    /// 復元した内容は最新ではない可能性がある。呼び出し側は、差分を取り込んだ後に、状態を `Ready` にする。
    /// `Ready` にするまで、検索は、結果が最新ではない可能性があることを発行する。
    pub fn install_restored(
        &self,
        file_table: FileTable,
        node_tables: NodeTables,
        buckets: BucketSegments,
    ) -> u64 {
        let epoch = self.take_epoch();
        self.cell.replace(IndexSnapshot::restored(
            file_table,
            node_tables,
            buckets,
            epoch,
        ));
        epoch
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::bucket::empty_bucket_segments;
    use crate::search::store::fixtures::{key_of, one_file};
    use crate::search::store::snapshot::IndexState;

    #[test]
    fn restarting_the_store_throws_the_current_index_away() {
        let k = key_of(0x6600_0000_0000_0001);
        let store = IndexStore::default();
        store.update(|s| s.with_files(vec![one_file(1, k, 0)]));
        assert_eq!(store.snapshot().search_occurrences_by_key(k).len(), 1);

        store.restart(Restart::Building);

        assert!(store.snapshot().search_occurrences_by_key(k).is_empty());
        assert!(store.snapshot().node_tables.get(1).is_none());
    }

    #[test]
    fn a_write_from_an_older_epoch_is_refused() {
        let k = key_of(0x7700_0000_0000_0001);
        let store = IndexStore::default();
        store.restart(Restart::Building);
        let mine = store.snapshot().epoch;

        assert!(store.update_if_epoch(mine, |s| s.with_files(vec![one_file(1, k, 0)])));
        assert_eq!(store.snapshot().search_occurrences_by_key(k).len(), 1);

        store.restart(Restart::Building);

        assert!(
            !store.update_if_epoch(mine, |s| s.with_files(vec![one_file(2, k, 0)])),
            "前の代の書き込みが通っている"
        );
        assert!(
            store.snapshot().search_occurrences_by_key(k).is_empty(),
            "差し替えた索引に前の代が書き込んだ"
        );
    }

    #[test]
    fn every_restart_starts_a_new_epoch() {
        let store = IndexStore::default();
        let first = store.snapshot().epoch;

        store.restart(Restart::Restoring);
        let second = store.snapshot().epoch;
        store.install_restored(
            FileTable::default(),
            NodeTables::default(),
            empty_bucket_segments(),
        );
        let third = store.snapshot().epoch;

        assert!(second > first, "restart で代が上がっていない");
        assert!(third > second, "install_restored で代が上がっていない");
    }

    #[test]
    fn an_ordinary_update_keeps_the_epoch() {
        let k = key_of(0x8800_0000_0000_0001);
        let store = IndexStore::default();
        store.restart(Restart::Building);
        let mine = store.snapshot().epoch;

        store.update(|s| s.with_files(vec![one_file(1, k, 0)]));
        store.update(|s| s.with_state(IndexState::Ready));

        assert_eq!(store.snapshot().epoch, mine, "普通の更新で代が動いた");
    }

    #[test]
    fn an_installed_restore_says_it_is_still_updating() {
        use crate::search::store::bucket::empty_bucket_segments;

        let store = IndexStore::default();
        store.install_restored(
            FileTable::default(),
            NodeTables::default(),
            empty_bucket_segments(),
        );

        assert_eq!(store.snapshot().state, IndexState::Updating);
    }
}
