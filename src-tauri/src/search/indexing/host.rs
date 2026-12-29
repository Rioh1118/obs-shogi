//! 索引の準備が使用する、アプリの機能。

use std::path::Path;

use tokio::sync::mpsc::UnboundedSender;

use crate::search::events::EventSink;
use crate::storage::BlobStore;
use crate::workspace::watch::ChangedPaths;

/// イベントの発行、キャッシュの保存先、ワークスペースの監視。
pub trait IndexHost: EventSink + 'static {
    /// 索引のキャッシュの保存先を返す。
    fn cache(&self) -> Result<Box<dyn BlobStore>, String>;

    /// `root` の監視を開始する。前に開始した監視は終了する。
    fn watch(&self, root: &Path) -> Result<(), String>;

    /// `root` の変更を `changed` に送信するように登録する。登録する前に発生した変更は送信しない。
    ///
    /// 監視しているワークスペースが `root` ではない場合は、登録しないで `false` を返す。
    fn feed(&self, root: &Path, changed: UnboundedSender<ChangedPaths>) -> bool;
}
