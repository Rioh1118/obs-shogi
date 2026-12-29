//! ワークスペースを開く処理。復元、走査、全件の構築の順序を隠蔽する。

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::task::spawn_blocking;

use crate::search::cache::checkpoint;
use crate::search::catalog::{Catalog, CatalogedFile};
use crate::search::indexing::full_build::build_all;
use crate::search::indexing::host::IndexHost;
use crate::search::indexing::run::IndexRun;
use crate::search::indexing::workspace::{FirstIngest, IngestTasks, Workspace};
use crate::search::message::ScreenMessage;
use crate::search::scan::{scan_in_background, Scan, ScanError};
use crate::search::status::IndexStatus;
use crate::search::store::contents::IndexContents;
use crate::search::store::index_store::{IndexStore, Restart, Superseded};
use crate::search::warnings::{scan_failure, IndexSurvival, IndexWarnPayload};

/// ワークスペースの索引を準備する値。アプリのプロセスに1つだけ作成する。
#[derive(Debug)]
pub struct Indexer {
    store: Arc<IndexStore>,
    tasks: Arc<IngestTasks>,
}

impl Indexer {
    /// `store` の索引を準備する値を作成する。
    pub fn new(store: Arc<IndexStore>) -> Self {
        Self {
            store,
            tasks: Arc::default(),
        }
    }

    /// ワークスペースの監視と、索引の準備を開始して、対象の棋譜の数を返す。索引の準備の完了を待たない。
    ///
    /// 前の索引を破棄してから、キャッシュから復元する。復元に失敗した場合は、全件を構築する。
    /// 監視を開始できない場合も、エラーにしない。Tokio のランタイムの中で呼び出す。
    ///
    /// # エラー
    ///
    /// 全件の構築の前に、ワークスペースを走査できない場合に、画面に表示する文を返す。索引は空のままになる。
    pub async fn open(
        &self,
        host: Arc<dyn IndexHost>,
        root: PathBuf,
    ) -> Result<u32, ScreenMessage> {
        if let Err(e) = host.watch(&root) {
            log::warn!("[index] ワークスペースを監視できない: {e}");
        }
        let restoring = IndexRun::restart(host.clone(), self.store.clone(), Restart::Restoring);
        ignore_superseded(restoring.announce(IndexStatus::Restoring));

        match restore(host.clone(), &root).await {
            Ok((contents, catalog)) => Ok(self.resume(host, root, contents, catalog)),
            Err(e) => {
                log::info!("[index] キャッシュから復元できないので、全件を構築する: {e}");
                self.build(host, root).await
            }
        }
    }

    fn resume(
        &self,
        host: Arc<dyn IndexHost>,
        root: PathBuf,
        contents: IndexContents,
        catalog: Catalog,
    ) -> u32 {
        let total = catalog.len() as u32;
        log::info!("[index] キャッシュから復元した（{total} 件）");
        let run = IndexRun::restored(host, self.store.clone(), contents);
        ignore_superseded(run.announce(IndexStatus::Restored { total }));
        ignore_superseded(
            Workspace::new(run, root, catalog).start_ingest(&self.tasks, FirstIngest::ScanNow),
        );
        total
    }

    async fn build(&self, host: Arc<dyn IndexHost>, root: PathBuf) -> Result<u32, ScreenMessage> {
        let run = IndexRun::restart(host, self.store.clone(), Restart::Building);
        let scanned = scan_in_background(&root).await;
        ignore_superseded(announce_scan(&run, &root, &scanned));
        // TODO(#403): このエラー（`openError`）を画面に表示するかどうかを決定する。
        let scan = scanned.map_err(|e| scan_failure(&e, IndexSurvival::Gone))?;

        let (catalog, files) = Catalog::first(&scan.files);
        let total = catalog.len() as u32;
        let (tasks, partial) = (self.tasks.clone(), scan.is_partial());
        tokio::spawn(async move {
            ignore_superseded(build_then_ingest(run, root, catalog, files, partial, &tasks).await);
        });
        Ok(total)
    }
}

async fn restore(
    host: Arc<dyn IndexHost>,
    root: &Path,
) -> Result<(IndexContents, Catalog), String> {
    let root = root.to_path_buf();
    spawn_blocking(move || checkpoint::restore(host.cache()?.as_ref(), &root))
        .await
        .unwrap_or_else(|e| Err(format!("the restore crashed: {e}")))
}

fn announce_scan(
    run: &IndexRun,
    root: &Path,
    scanned: &Result<Scan, ScanError>,
) -> Result<(), Superseded> {
    match scanned {
        Ok(scan) => {
            for warning in IndexWarnPayload::unreadable(
                &scan.unreadable,
                scan.unknown_gaps,
                &HashSet::new(),
                IndexSurvival::Gone,
            ) {
                run.warn(warning)?;
            }
            run.announce(IndexStatus::Building {
                total: scan.files.len() as u32,
                indexed: 0,
                partially_unreadable: scan.is_partial(),
            })
        }
        Err(e) => {
            run.warn(IndexWarnPayload::scan_failed(root, e, IndexSurvival::Gone))?;
            run.announce(IndexStatus::BuildFailed)
        }
    }
}

async fn build_then_ingest(
    run: IndexRun,
    root: PathBuf,
    catalog: Catalog,
    files: Vec<CatalogedFile>,
    partially_unreadable: bool,
    tasks: &IngestTasks,
) -> Result<(), Superseded> {
    build_all(&run, files, partially_unreadable).await?;
    let workspace = Workspace::new(run, root, catalog);
    workspace
        .clone()
        .start_ingest(tasks, FirstIngest::WaitForChange)?;
    workspace.write_checkpoint().await
}

/// 別の処理が索引を開き直した場合は、その処理が状態を発行するので、何も実行しない。
fn ignore_superseded(result: Result<(), Superseded>) {
    if result.is_err() {
        log::info!("[index] 開き直されたので、前のワークスペースの処理を終了する");
    }
}
