//! アプリの全体で共有する索引。値の置き換えのロックと、`Epoch` の割り当てを隠蔽する。

use std::sync::Arc;

use parking_lot::RwLock;
use thiserror::Error;

use crate::search::store::contents::IndexContents;
use crate::search::types::IndexState;

/// 索引を開き直した回数を表す番号。`IndexStore::restart` と `IndexStore::install_restored` だけが割り当てる。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Epoch(u64);

/// 索引が、別の処理によって開き直された。呼び出し側は処理を終了する。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("the index was reopened")]
pub struct Superseded;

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
            Restart::Restoring => Self::Restoring,
            Restart::Building => Self::Building,
        }
    }
}

/// ある時点の索引。
#[derive(Debug)]
pub struct IndexSnapshot {
    state: IndexState,
    epoch: Epoch,
    contents: IndexContents,
}

impl IndexSnapshot {
    /// 索引が最新である場合に `true` を返す。
    pub fn is_ready(&self) -> bool {
        self.state == IndexState::Ready
    }

    pub fn contents(&self) -> &IndexContents {
        &self.contents
    }
}

/// 現在の索引を保持する値。複数のスレッドから、同時に読み取りと書き込みができる。
///
/// ワークスペースを開き直しても、実行中の構築と差分の取り込みは中断しない。
/// 実行中の処理は、開始した時点の `Epoch` を渡して、別のワークスペースの索引に書き込まないようにする。
#[derive(Debug)]
pub struct IndexStore {
    current: RwLock<Arc<IndexSnapshot>>,
}

impl Default for IndexStore {
    fn default() -> Self {
        Self {
            current: RwLock::new(Arc::new(IndexSnapshot {
                state: IndexState::Empty,
                epoch: Epoch::default(),
                contents: IndexContents::default(),
            })),
        }
    }
}

impl IndexStore {
    /// 現在の索引を返す。戻り値は、その後の書き込みの影響を受けない。
    pub fn snapshot(&self) -> Arc<IndexSnapshot> {
        self.current.read().clone()
    }

    /// 索引の `Epoch` が引数と一致する場合に、現在の索引を返す。
    pub fn snapshot_at(&self, epoch: Epoch) -> Result<Arc<IndexSnapshot>, Superseded> {
        let snapshot = self.snapshot();
        if snapshot.epoch == epoch {
            Ok(snapshot)
        } else {
            Err(Superseded)
        }
    }

    /// 索引を空にして、状態を `at` にする。新しい `Epoch` を返す。
    ///
    /// 呼び出し側は戻り値を保持して、その後の書き込みに使用する。
    pub fn restart(&self, at: Restart) -> Epoch {
        self.replace(at.into(), IndexContents::default())
    }

    /// 現在の索引を、復元した内容に置き換えて、状態を `Updating` にする。新しい `Epoch` を返す。
    ///
    /// 復元した内容は最新ではない可能性がある。呼び出し側は、差分を取り込んだ後に、状態を `Ready` にする。
    pub fn install_restored(&self, contents: IndexContents) -> Epoch {
        self.replace(IndexState::Updating, contents)
    }

    fn replace(&self, state: IndexState, contents: IndexContents) -> Epoch {
        let mut current = self.current.write();
        let epoch = Epoch(current.epoch.0 + 1);
        *current = Arc::new(IndexSnapshot {
            state,
            epoch,
            contents,
        });
        epoch
    }

    /// 索引の `Epoch` が引数と一致する場合だけ、状態を置き換える。
    pub fn set_state(&self, epoch: Epoch, state: IndexState) -> Result<(), Superseded> {
        self.change(epoch, |current| (state, current.contents.clone()))
    }

    /// 索引の `Epoch` が引数と一致する場合だけ、`edit` を適用した内容に置き換える。
    ///
    /// `edit` の実行中は、索引の読み取りがブロックする。`edit` の中で `IndexStore` のメソッドを呼び出すと、
    /// デッドロックする。
    pub fn edit(
        &self,
        epoch: Epoch,
        edit: impl FnOnce(&mut IndexContents),
    ) -> Result<(), Superseded> {
        self.change(epoch, |current| {
            let mut contents = current.contents.clone();
            edit(&mut contents);
            (current.state, contents)
        })
    }

    fn change(
        &self,
        epoch: Epoch,
        next: impl FnOnce(&IndexSnapshot) -> (IndexState, IndexContents),
    ) -> Result<(), Superseded> {
        let mut current = self.current.write();
        if current.epoch != epoch {
            return Err(Superseded);
        }
        let (state, contents) = next(&current);
        *current = Arc::new(IndexSnapshot {
            state,
            epoch,
            contents,
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::position::position_key::PositionKey;
    use crate::search::store::fixtures::{key_of, one_file};

    fn hits(store: &IndexStore, key: PositionKey) -> usize {
        store.snapshot().contents().find(key).len()
    }

    #[test]
    fn restarting_starts_from_an_empty_index() {
        let key = key_of(0x6600_0000_0000_0001);
        for (at, state) in [
            (Restart::Restoring, IndexState::Restoring),
            (Restart::Building, IndexState::Building),
        ] {
            let store = IndexStore::default();
            let epoch = store.restart(at);
            store
                .edit(epoch, |c| c.add(vec![one_file(1, key)]))
                .expect("書けない");
            assert_eq!(hits(&store, key), 1);

            store.restart(at);

            assert_eq!(hits(&store, key), 0);
            assert!(store.snapshot().contents().files().get(1).is_none());
            assert_eq!(store.snapshot().state, state);
        }
    }

    #[test]
    fn a_write_from_an_older_epoch_is_refused() {
        let key = key_of(0x7700_0000_0000_0001);
        let store = IndexStore::default();
        let mine = store.restart(Restart::Building);
        store.restart(Restart::Building);

        assert_eq!(
            store.edit(mine, |c| c.add(vec![one_file(2, key)])),
            Err(Superseded),
            "前の epoch の書き込みが通っている"
        );
        assert_eq!(store.set_state(mine, IndexState::Ready), Err(Superseded));
        assert!(store.snapshot_at(mine).is_err());
        assert_eq!(hits(&store, key), 0);
        assert!(!store.snapshot().is_ready());
    }

    #[test]
    fn every_restart_starts_a_new_epoch() {
        let store = IndexStore::default();
        let epochs = [
            store.snapshot().epoch,
            store.restart(Restart::Restoring),
            store.install_restored(IndexContents::default()),
            store.restart(Restart::Building),
        ];

        assert!(epochs.windows(2).all(|w| w[1].0 > w[0].0), "{epochs:?}");
        assert_eq!(store.snapshot().epoch, epochs[3]);
    }

    #[test]
    fn an_ordinary_change_keeps_the_epoch_and_the_rest() {
        let key = key_of(0x8800_0000_0000_0001);
        let store = IndexStore::default();
        let epoch = store.restart(Restart::Building);

        store
            .edit(epoch, |c| c.add(vec![one_file(1, key)]))
            .expect("書けない");
        assert_eq!(store.snapshot().state, IndexState::Building);
        store.set_state(epoch, IndexState::Ready).expect("書けない");

        assert!(store.snapshot_at(epoch).is_ok_and(|s| s.is_ready()));
        assert_eq!(hits(&store, key), 1, "状態の変更で内容が消えた");
    }

    #[test]
    fn a_snapshot_taken_before_a_write_does_not_see_it() {
        let key = key_of(0x8800_0000_0000_0001);
        let store = IndexStore::default();
        let epoch = store.restart(Restart::Building);
        let before = store.snapshot();

        store
            .edit(epoch, |c| c.add(vec![one_file(1, key)]))
            .expect("書けない");

        assert!(before.contents().find(key).is_empty());
    }

    #[test]
    fn an_installed_restore_says_it_is_still_updating() {
        let store = IndexStore::default();
        store.install_restored(IndexContents::default());
        assert_eq!(store.snapshot().state, IndexState::Updating);
    }
}
