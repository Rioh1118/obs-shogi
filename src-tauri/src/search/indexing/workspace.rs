//! 索引の準備が完了したワークスペースの、変更の取り込みと、キャッシュの書き込み。
//!
//! 取り込みを同時に1つだけ実行する制御と、キャッシュを書き込む時機を隠蔽する。

use std::future::Future;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver};
use tokio::sync::{Mutex, Notify};
use tokio::task::{spawn_blocking, JoinSet};
use tokio::time::{sleep, sleep_until, Instant};

use crate::search::cache::checkpoint;
use crate::search::catalog::Catalog;
use crate::search::indexing::rescan::{rescan, Ledger};
use crate::search::indexing::run::IndexRun;
use crate::search::store::index_store::{IndexSnapshot, Superseded};
use crate::workspace::watch::ChangedPaths;

/// 現在のワークスペースの変更を取り込むタスク。次のワークスペースのタスクを開始すると、中止する。
#[derive(Debug, Default)]
pub(super) struct IngestTasks(parking_lot::Mutex<JoinSet<()>>);

/// ワークスペースを開いた直後の、最初の取り込みの方法。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum FirstIngest {
    /// 変更の通知を待たないで、全件を走査する。復元した索引は、最新ではない可能性がある
    ScanNow,
    /// 変更の通知を待つ
    WaitForChange,
}

/// 索引の準備が完了したワークスペース。
pub(super) struct Workspace {
    run: IndexRun,
    root: PathBuf,
    /// 取り込みの実行中はロックを保持する。キャッシュには、取り込みの途中の内容を書き込まない
    ledger: Mutex<Ledger>,
    checkpoint_due: Notify,
}

impl Workspace {
    pub(super) fn new(run: IndexRun, root: PathBuf, catalog: Catalog) -> Arc<Self> {
        Arc::new(Self {
            run,
            root,
            ledger: Mutex::new(Ledger {
                catalog,
                partially_unreadable: None,
            }),
            checkpoint_due: Notify::new(),
        })
    }

    /// ワークスペースの変更を取り込むタスクと、キャッシュを書き込むタスクを開始する。`tasks` の前のタスクは中止する。
    ///
    /// 監視を登録できない場合は、ログに出力して、その後の変更を取り込まない。
    pub(super) fn start_ingest(
        self: Arc<Self>,
        tasks: &IngestTasks,
        first: FirstIngest,
    ) -> Result<(), Superseded> {
        let mut tasks = tasks.0.lock();
        self.run.snapshot()?;
        *tasks = JoinSet::new();

        let (tx, rx) = unbounded_channel();
        if !self.run.host().feed(&self.root, tx) {
            log::warn!(
                "[index] 監視しているワークスペースではないので、変更を取り込まない: {}",
                self.root.display()
            );
        }
        let writer = self.clone();
        tasks.spawn(async move {
            let Superseded = pace_checkpoints(&writer.checkpoint_due, CHECKPOINT_PACE, || {
                writer.write_checkpoint()
            })
            .await;
        });
        tasks.spawn(async move {
            if self.ingest(rx, first).await == Err(Superseded) {
                log::info!("[index] 開き直されたので、変更の取り込みを終了する");
            }
        });
        Ok(())
    }

    async fn ingest(
        &self,
        mut changes: UnboundedReceiver<ChangedPaths>,
        first: FirstIngest,
    ) -> Result<(), Superseded> {
        if first == FirstIngest::ScanNow {
            self.take_in(None).await?;
        }
        while let Some(mut changed) = changes.recv().await {
            while let Ok(more) = changes.try_recv() {
                changed.extend(more);
            }
            self.take_in(Some(&changed)).await?;
        }
        Ok(())
    }

    async fn take_in(&self, changed: Option<&ChangedPaths>) -> Result<(), Superseded> {
        let mut ledger = self.ledger.lock().await;
        if rescan(&self.run, &self.root, &mut ledger, changed).await? {
            self.checkpoint_due.notify_one();
        }
        Ok(())
    }

    /// 現在の索引と棋譜の一覧を、キャッシュに書き込む。失敗した場合は、エラーを返さないで、ログに出力する。
    ///
    /// 失敗した場合、次の起動では、前のキャッシュから復元するか、全件を構築する。
    pub(super) async fn write_checkpoint(&self) -> Result<(), Superseded> {
        let (snapshot, catalog) = self.checkpoint().await?;
        let (host, root) = (self.run.host().clone(), self.root.clone());
        let written = spawn_blocking(move || {
            let blobs = host.cache()?;
            checkpoint::save(blobs.as_ref(), &root, snapshot.contents(), &catalog)
        })
        .await;
        match written {
            Ok(Ok(())) => log::debug!("[index cache] チェックポイントを書いた"),
            Ok(Err(e)) => log::error!("[index cache] チェックポイントを書けない: {e}"),
            Err(e) => log::error!("[index cache] チェックポイントを書く処理が落ちた: {e}"),
        }
        Ok(())
    }

    async fn checkpoint(&self) -> Result<(Arc<IndexSnapshot>, Catalog), Superseded> {
        let ledger = self.ledger.lock().await;
        Ok((self.run.snapshot()?, ledger.catalog.clone()))
    }
}

#[derive(Debug, Clone, Copy)]
struct CheckpointPace {
    /// 最後の変更から書き込みまでの時間
    quiet: Duration,
    /// 前の書き込みから次の書き込みまでの最小の時間
    min_interval: Duration,
}

const CHECKPOINT_PACE: CheckpointPace = CheckpointPace {
    quiet: Duration::from_secs(10),
    min_interval: Duration::from_secs(300),
};

/// `due` の通知を受け取るたびに、`pace` の時間を待って `write` を呼び出す。`write` が `Superseded` を返すと終了する。
async fn pace_checkpoints<W>(
    due: &Notify,
    pace: CheckpointPace,
    mut write: impl FnMut() -> W,
) -> Superseded
where
    W: Future<Output = Result<(), Superseded>>,
{
    let mut written_at: Option<Instant> = None;
    loop {
        due.notified().await;
        wait_until_quiet(due, pace.quiet).await;
        if let Some(at) = written_at {
            sleep_until(at + pace.min_interval).await;
        }
        if let Err(superseded) = write().await {
            return superseded;
        }
        written_at = Some(Instant::now());
    }
}

async fn wait_until_quiet(due: &Notify, quiet: Duration) {
    loop {
        tokio::select! {
            () = due.notified() => {}
            () = sleep(quiet) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::events::{EventSink, SearchEvent};
    use crate::search::indexing::host::IndexHost;
    use crate::search::store::index_store::{IndexStore, Restart};
    use crate::storage::BlobStore;
    use std::fs;
    use std::path::Path;
    use test_support::dir::temp_dir;
    use tokio::sync::mpsc::UnboundedSender;

    struct NoHost;

    impl EventSink for NoHost {
        fn emit(&self, _: SearchEvent) {}
    }

    impl IndexHost for NoHost {
        fn cache(&self) -> Result<Box<dyn BlobStore>, String> {
            Err("置き場がない".to_owned())
        }

        fn watch(&self, _: &Path) -> Result<(), String> {
            Ok(())
        }

        fn feed(&self, _: &Path, _: UnboundedSender<ChangedPaths>) -> bool {
            false
        }
    }

    fn workspace(store: &Arc<IndexStore>) -> Arc<Workspace> {
        workspace_at(PathBuf::from("/k"), store)
    }

    fn workspace_at(root: PathBuf, store: &Arc<IndexStore>) -> Arc<Workspace> {
        let run = IndexRun::restart(Arc::new(NoHost), store.clone(), Restart::Building);
        Workspace::new(run, root, Catalog::default())
    }

    const PACE: CheckpointPace = CheckpointPace {
        quiet: Duration::from_secs(10),
        min_interval: Duration::from_secs(300),
    };

    #[tokio::test(start_paused = true)]
    async fn a_new_notice_restarts_the_quiet_wait() {
        let due = Arc::new(Notify::new());
        let started = Instant::now();

        let poke = due.clone();
        tokio::spawn(async move {
            sleep(Duration::from_secs(6)).await;
            poke.notify_one();
        });
        wait_until_quiet(&due, PACE.quiet).await;

        assert_eq!(
            started.elapsed(),
            Duration::from_secs(16),
            "途中の知らせで静けさを数え直していない"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn checkpoints_wait_for_quiet_and_keep_their_distance() {
        let due = Arc::new(Notify::new());
        let started = Instant::now();
        let mut written = Vec::new();

        let poke = due.clone();
        tokio::spawn(async move {
            poke.notify_one();
            sleep(Duration::from_secs(20)).await;
            poke.notify_one();
        });
        pace_checkpoints(&due, PACE, || {
            written.push(started.elapsed());
            let last = written.len() == 2;
            async move {
                if last {
                    Err(Superseded)
                } else {
                    Ok(())
                }
            }
        })
        .await;

        assert_eq!(
            written,
            [Duration::from_secs(10), Duration::from_secs(310)],
            "静けさか最短の間を守っていない"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_checkpoint_waits_for_the_rescan_in_progress() {
        let workspace = workspace(&Arc::default());
        let started = Instant::now();

        let rescanning = workspace.ledger.lock().await;
        let taking = tokio::spawn({
            let workspace = workspace.clone();
            async move { workspace.checkpoint().await.map(|_| started.elapsed()) }
        });
        sleep(Duration::from_secs(5)).await;
        drop(rescanning);

        assert_eq!(
            taking.await.expect("落ちた"),
            Ok(Duration::from_secs(5)),
            "取り込みの途中の内容を書いている"
        );
    }

    #[tokio::test]
    async fn only_a_changed_index_asks_for_a_checkpoint() {
        let root = temp_dir("checkpoint-due");
        let workspace = workspace_at(root.clone(), &Arc::default());
        let is_due = || std::pin::pin!(workspace.checkpoint_due.notified()).enable();

        workspace.take_in(None).await.expect("開き直していない");
        assert!(!is_due(), "変更がないのに、書き込みを予約した");

        fs::write(root.join("a.kif"), "手合割：平手\n").expect("書けない");
        workspace.take_in(None).await.expect("開き直していない");
        assert!(is_due(), "変更した索引の書き込みを予約していない");
        fs::remove_dir_all(root).ok();
    }

    #[tokio::test]
    async fn a_reopened_workspace_takes_no_checkpoint_and_starts_no_task() {
        let store = Arc::<IndexStore>::default();
        let workspace = workspace(&store);
        store.restart(Restart::Restoring);
        let tasks = IngestTasks::default();

        assert_eq!(workspace.write_checkpoint().await, Err(Superseded));
        assert_eq!(
            workspace.start_ingest(&tasks, FirstIngest::ScanNow),
            Err(Superseded)
        );
        assert!(tasks.0.lock().is_empty());
    }
}
