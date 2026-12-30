//! ワークスペースを1回開いた時点の索引への、書き込みと発行。

use std::path::Path;
use std::sync::Arc;

use crate::search::events::SearchEvent;
use crate::search::indexing::host::IndexHost;
use crate::search::status::IndexStatus;
use crate::search::store::contents::IndexContents;
use crate::search::store::index_store::{Epoch, IndexSnapshot, IndexStore, Restart, Superseded};
use crate::search::types::{IndexProgressPayload, IndexState};
use crate::search::warnings::IndexWarnPayload;

/// 索引を開き直してから、次に開き直すまでの、索引への書き込みとイベントの発行。
///
/// 全部のメソッドは、索引が別の処理によって開き直された後は、何も実行しないで `Superseded` を返す。
/// 前のワークスペースの内容と警告が、開き直した後の索引と画面に混ざらないようにするためである。
#[derive(Clone)]
pub(super) struct IndexRun {
    host: Arc<dyn IndexHost>,
    store: Arc<IndexStore>,
    epoch: Epoch,
}

impl IndexRun {
    /// 索引を空にして、状態を `at` にする。
    pub(super) fn restart(host: Arc<dyn IndexHost>, store: Arc<IndexStore>, at: Restart) -> Self {
        let epoch = store.restart(at);
        Self { host, store, epoch }
    }

    /// 索引を、復元した内容に置き換える。
    pub(super) fn restored(
        host: Arc<dyn IndexHost>,
        store: Arc<IndexStore>,
        contents: IndexContents,
    ) -> Self {
        let epoch = store.install_restored(contents);
        Self { host, store, epoch }
    }

    pub(super) fn host(&self) -> &Arc<dyn IndexHost> {
        &self.host
    }

    pub(super) fn snapshot(&self) -> Result<Arc<IndexSnapshot>, Superseded> {
        self.store.snapshot_at(self.epoch)
    }

    pub(super) fn edit(&self, edit: impl FnOnce(&mut IndexContents)) -> Result<(), Superseded> {
        self.store.edit(self.epoch, edit)
    }

    pub(super) fn set_state(&self, state: IndexState) -> Result<(), Superseded> {
        self.store.set_state(self.epoch, state)
    }

    /// 索引の状態を画面に発行する。`IndexStore` の状態は変更しない。
    pub(super) fn announce(&self, status: IndexStatus) -> Result<(), Superseded> {
        let counts = self.snapshot()?.contents().files().counts();
        self.host
            .emit(SearchEvent::IndexState(status.payload(counts)));
        Ok(())
    }

    /// 処理した棋譜の数を画面に発行する。`current` は、最後に処理した棋譜のパスである。
    pub(super) fn progress(
        &self,
        current: &Path,
        done_files: u32,
        total_files: u32,
    ) -> Result<(), Superseded> {
        self.snapshot()?;
        self.host
            .emit(SearchEvent::IndexProgress(IndexProgressPayload {
                current_path: current.to_string_lossy().into_owned(),
                done_files,
                total_files,
            }));
        Ok(())
    }

    pub(super) fn warn(&self, warning: IndexWarnPayload) -> Result<(), Superseded> {
        self.snapshot()?;
        self.host.emit(SearchEvent::IndexWarn(warning));
        Ok(())
    }
}
