//! 開いているワークスペースの走査の結果の保持と、差分の取り込み。
//!
//! 走査の結果と索引を一致させる処理、差分の取り込みを同時に1つだけ実行する制御、
//! キャッシュを書き込む時機を隠蔽する。

use std::{
    collections::HashMap,
    ops::ControlFlow,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use tauri::{AppHandle, Manager};

use crate::search::emit::emit;
use tokio::{
    sync::{Mutex, Notify},
    task, time,
};

use crate::search::announce::{
    announce_progress, announce_state, build_failure, warn_scan_failed, warn_unreadable,
    IndexAnnouncement, IndexProgress, IndexSurvival, RescanOutcome,
};
use crate::search::cache::format;
use crate::search::index::file_build::{self, build_file_index};
use crate::search::message::ScreenMessage;
use crate::search::read::fs_scan::{
    carry_over_unreadable, diff_snapshot, path_key, restat, scan_kifu_files, snapshot_from_records,
    FileRecord, ScanDiff, ScanError, ScanOptions, ScanSnapshot,
};
use crate::search::store::bucket::{empty_buckets, BucketEntries, FileBucketEntries};
use crate::search::store::index_store::IndexStore;
use crate::search::store::node_table::NodeTable;
use crate::search::store::snapshot::{IndexSnapshot, IndexState as StoreIndexState};
use crate::search::types::{
    FileEntry, FileId, IndexProgressPayload, IndexWarnPayload, EVT_INDEX_PROGRESS, EVT_INDEX_WARN,
};
use crate::workspace::watch::{is_kifu_temp_file, ChangedPaths, WorkspaceWatch};

#[derive(Debug, Default)]
struct Inner {
    epoch: u64,

    root_dir: Option<PathBuf>,
    scan: ScanSnapshot,

    path_to_id: HashMap<String, FileId>,
    next_file_id: FileId,
    partially_unreadable: Option<bool>,

    ingest_task: Option<task::JoinHandle<()>>,
    checkpoint_task: Option<task::JoinHandle<()>>,
}

#[derive(Clone, Copy)]
struct CheckpointPace {
    quiet: Duration,
    min_interval: Duration,
}

const CHECKPOINT_PACE: CheckpointPace = CheckpointPace {
    quiet: Duration::from_secs(10),
    min_interval: Duration::from_secs(300),
};

/// キャッシュに書き込む、索引と走査の結果の組。
///
/// 全部のフィールドは、同じ時点の値である。時点が異なると、次に復元したときに、
/// `path_to_id` にない `FileId` が索引に残り、新しい棋譜の `FileId` と重複する。
pub struct Checkpoint {
    pub root_dir: PathBuf,
    pub snap: Arc<IndexSnapshot>,
    pub scan: ScanSnapshot,
    pub path_to_id: HashMap<String, FileId>,
    /// 次に登録する棋譜に割り当てる `FileId`
    pub next_file_id: FileId,
}

impl Checkpoint {
    /// 索引のキャッシュを、アプリのキャッシュのフォルダに書き込む。
    ///
    /// 書き込みに失敗した場合は、エラーを返さないで、ログに出力する。次の起動では、
    /// 前のキャッシュがある場合はそのキャッシュから復元して、ない場合は全件を構築する。
    /// 完了するまでスレッドをブロックするので、`spawn_blocking` の中で呼び出す。
    pub fn save_to_app_cache(&self, app: &AppHandle) {
        match crate::storage::app_cache(app, "index") {
            Ok(blobs) => {
                let _ = format::save_checkpoint(
                    &blobs,
                    &self.root_dir,
                    &self.snap,
                    &self.scan,
                    &self.path_to_id,
                    self.next_file_id,
                );
            }
            Err(e) => log::error!("[index cache] チェックポイントの置き場を作れない: {e}"),
        }
    }
}

/// 開いているワークスペースのパス、走査の結果、`FileId` の割り当てを保持する値。
///
/// ロックを取得する順序は、`one_at_a_time`、`inner`、`IndexStore` の順である。
#[derive(Debug, Default)]
pub struct ProjectManager {
    inner: Mutex<Inner>,
    one_at_a_time: Mutex<()>,
    checkpoint_due: Notify,
}

impl ProjectManager {
    pub fn new() -> Self {
        Self::default()
    }

    /// 全件の構築、または復元の、走査の結果を保存する。保存した場合は `true` を返す。
    ///
    /// 新しい `epoch` の結果を保存済みの場合は、何も変更しないで `false` を返す。
    /// `false` の場合、呼び出し側は `start_ingest` を呼び出さない。
    ///
    /// `epoch` には、`IndexStore::restart` または `IndexStore::install_restored` の戻り値を渡す。
    pub async fn install_after_full_build(
        &self,
        epoch: u64,
        root_dir: PathBuf,
        scan: ScanSnapshot,
        path_to_id: HashMap<String, FileId>,
        next_file_id: FileId,
    ) -> bool {
        let mut g = self.inner.lock().await;
        if epoch < g.epoch {
            log::info!("[project] 据え直された後の構築なので帳簿を据えない（epoch={epoch}）");
            return false;
        }
        g.epoch = epoch;
        g.root_dir = Some(root_dir);
        g.scan = scan;
        g.path_to_id = path_to_id;
        g.next_file_id = next_file_id;
        g.partially_unreadable = None;
        true
    }

    /// ワークスペースの変更を取り込むタスクと、キャッシュを書き込むタスクを開始する。前に開始したタスクは中止する。
    ///
    /// `install_after_full_build` で `epoch` の走査の結果を保存した後に呼び出す。
    /// `epoch` が保存した値と一致しない場合は、何も実行しないで `Ok` を返す。
    /// 呼び出す前に発生した変更は、取り込まない。
    ///
    /// # エラー
    ///
    /// ワークスペースのパスを保存していない場合と、`WorkspaceWatch` が別のワークスペースを監視している場合に返す。
    /// エラーを返した場合も、キャッシュを書き込むタスクは実行を続ける。
    pub async fn start_ingest(
        self: Arc<Self>,
        app: AppHandle,
        store: Arc<IndexStore>,
        epoch: u64,
    ) -> Result<(), String> {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<ChangedPaths>();
        let mut g = self.inner.lock().await;
        if epoch != g.epoch {
            return Ok(());
        }
        for h in [g.ingest_task.take(), g.checkpoint_task.take()]
            .into_iter()
            .flatten()
        {
            h.abort();
        }

        let (pm, app2, store2) = (self.clone(), app.clone(), store.clone());
        g.checkpoint_task = Some(task::spawn(async move {
            pace_checkpoints(&pm.checkpoint_due, CHECKPOINT_PACE, || {
                pm.write_checkpoint(&app2, &store2, epoch)
            })
            .await;
        }));

        let root = g.root_dir.clone().ok_or("project root_dir is not set")?;
        if !app.state::<WorkspaceWatch>().feed_index(&root, tx) {
            return Err(format!(
                "監視しているワークスペースが索引のワークスペースと違う（{}）",
                root.display()
            ));
        }

        let pm = self.clone();
        g.ingest_task = Some(task::spawn(async move {
            while let Some(mut changed) = rx.recv().await {
                while let Ok(more) = rx.try_recv() {
                    changed.extend(more);
                }
                let outcome = pm
                    .run_rescan_diff_apply(app.clone(), store.clone(), Some(&changed))
                    .await;
                announce_state(&app, &store, epoch, IndexAnnouncement::Rescanned(outcome));
            }
        }));
        Ok(())
    }

    async fn write_checkpoint(&self, app: &AppHandle, store: &IndexStore, epoch: u64) {
        let Some(checkpoint) = self.checkpoint_of(store, epoch).await else {
            return;
        };
        let app = app.clone();
        if let Err(e) = task::spawn_blocking(move || checkpoint.save_to_app_cache(&app)).await {
            log::warn!("[index cache] チェックポイントを書く仕事が落ちた: {e}");
        }
    }

    async fn checkpoint_of(&self, store: &IndexStore, epoch: u64) -> Option<Checkpoint> {
        let _one_at_a_time = self.one_at_a_time.lock().await;
        let g = self.inner.lock().await;
        if g.epoch != epoch {
            return None;
        }
        Some(Checkpoint {
            root_dir: g.root_dir.clone()?,
            snap: store.snapshot_if_epoch(epoch)?,
            scan: g.scan.clone(),
            path_to_id: g.path_to_id.clone(),
            next_file_id: g.next_file_id,
        })
    }

    /// ワークスペースを走査して、前の走査との差分を索引に取り込む。
    ///
    /// `changed` の全部のパスが、前の走査の結果にある棋譜の書き換えの場合は、その棋譜だけを確認する。
    /// `None` の場合、その他のパスがある場合、復元または全件の構築の後の1回目の場合は、全件を走査する。
    ///
    /// 同時に1つだけ実行する。実行中に呼び出すと、前の取り込みの終了を待つ。
    /// 進行は `EVT_INDEX_STATE` と `EVT_INDEX_PROGRESS`、警告は `EVT_INDEX_WARN` で発行する。
    /// 完了の状態は発行しないので、呼び出し側が、戻り値を `announce_state` に渡す。
    ///
    /// 差分がない場合と、走査が失敗した場合は、索引の状態を変更しない。差分を適用した場合は `Ready` にする。
    /// 実行中にワークスペースが開き直された場合は、その後の書き込みを実行しないで、
    /// `RescanOutcome::Superseded` を返す。
    pub async fn run_rescan_diff_apply(
        &self,
        app: AppHandle,
        store: Arc<IndexStore>,
        changed: Option<&ChangedPaths>,
    ) -> RescanOutcome {
        let _one_at_a_time = self.one_at_a_time.lock().await;
        let (epoch, root, prev_scan, mut path_to_id, mut next_file_id, last_partial) = {
            let g = self.inner.lock().await;
            let Some(root) = g.root_dir.clone() else {
                return RescanOutcome::Superseded;
            };
            (
                g.epoch,
                root,
                g.scan.clone(),
                g.path_to_id.clone(),
                g.next_file_id,
                g.partially_unreadable,
            )
        };
        let commit = |f: &dyn Fn(&IndexSnapshot) -> IndexSnapshot| -> bool {
            if store.update_if_epoch(epoch, f) {
                return true;
            }
            log::warn!("[rescan] 索引が別の代に差し替わったので、差分の取り込みをやめる");
            false
        };

        let targeted = changed
            .zip(last_partial)
            .and_then(|(changed, partial)| Some((rescan_only(&prev_scan, changed)?, partial)));
        let (next_scan, diff, partial) = match targeted {
            Some((next_scan, partial)) => {
                let diff = diff_snapshot(&prev_scan, &next_scan);
                (next_scan, diff, partial)
            }
            None => match rescan_all(&app, &store, epoch, &root, &prev_scan).await {
                Ok(v) => v,
                Err(outcome) => return outcome,
            },
        };
        let snap = store.snapshot();

        let dirty_count = (diff.added.len() + diff.modified.len() + diff.removed.len()) as u32;
        if dirty_count == 0 {
            if store.snapshot().epoch != epoch {
                return RescanOutcome::Superseded;
            }
            let mut g = self.inner.lock().await;
            if epoch != g.epoch {
                return RescanOutcome::Superseded;
            }
            g.scan = next_scan;
            g.partially_unreadable = Some(partial);
            return RescanOutcome::Committed {
                partially_unreadable: partial,
            };
        }

        if !commit(&|s: &IndexSnapshot| s.with_state(StoreIndexState::Updating)) {
            return RescanOutcome::Superseded;
        }
        let mut done_dirty: u32 = 0;

        let gone: Vec<FileId> = diff
            .removed
            .iter()
            .filter_map(|path_key| path_to_id.remove(path_key))
            .collect();
        if !gone.is_empty() && !commit(&|s: &IndexSnapshot| s.with_tombstones(&gone)) {
            return RescanOutcome::Superseded;
        }

        announce_progress(
            &app,
            &store,
            epoch,
            IndexProgress::Updating {
                total: next_scan.by_path.len() as u32,
                dirty: dirty_count,
                partially_unreadable: partial,
            },
        );

        let mut last_emit = std::time::Instant::now();
        for path_key in &diff.removed {
            done_dirty += 1;
            if last_emit.elapsed() < crate::search::announce::EMIT_INTERVAL {
                continue;
            }
            last_emit = std::time::Instant::now();
            emit(
                &app,
                EVT_INDEX_PROGRESS,
                IndexProgressPayload {
                    current_path: path_key.clone(),
                    done_files: done_dirty,
                    total_files: dirty_count,
                },
            );
        }
        if !diff.removed.is_empty() {
            emit(
                &app,
                EVT_INDEX_PROGRESS,
                IndexProgressPayload {
                    current_path: String::new(),
                    done_files: done_dirty,
                    total_files: dirty_count,
                },
            );
        }

        struct PendingBuild {
            rec: FileRecord,
            file_id: FileId,
            new_gen: u32,
        }
        let mut pending: Vec<PendingBuild> = Vec::new();

        for rec in &diff.modified {
            let path_key = crate::search::read::fs_scan::path_key(&rec.path);
            let file_id = match path_to_id.get(&path_key).copied() {
                Some(id) => id,
                None => {
                    let id = next_file_id;
                    next_file_id = next_file_id.wrapping_add(1);
                    path_to_id.insert(path_key.clone(), id);
                    id
                }
            };
            let old_gen = snap.file_table.get(file_id).map(|e| e.r#gen).unwrap_or(0);
            let new_gen = old_gen.wrapping_add(1).max(1);
            pending.push(PendingBuild {
                rec: rec.clone(),
                file_id,
                new_gen,
            });
        }

        for rec in &diff.added {
            let path_key = crate::search::read::fs_scan::path_key(&rec.path);
            let file_id = next_file_id;
            next_file_id = next_file_id.wrapping_add(1);
            path_to_id.insert(path_key.clone(), file_id);
            pending.push(PendingBuild {
                rec: rec.clone(),
                file_id,
                new_gen: 1,
            });
        }

        if store.snapshot().epoch != epoch {
            return RescanOutcome::Superseded;
        }
        let unbuilt: Vec<FileBucketEntries> = pending
            .iter()
            .map(|pb| {
                (
                    FileEntry {
                        file_id: pb.file_id,
                        path: pb.rec.path.to_string_lossy().to_string(),
                        deleted: false,
                        indexed: false,
                        r#gen: pb.new_gen,
                    },
                    Arc::new(NodeTable::empty()),
                    empty_buckets(),
                )
            })
            .collect();

        let mut batch: Vec<FileBucketEntries> = Vec::with_capacity(pending.len());
        let read_one = |(pb, fallback): (PendingBuild, FileBucketEntries)| {
            let app = app.clone();
            async move {
                build_one_file(&app, &pb.rec, pb.file_id, pb.new_gen)
                    .await
                    .unwrap_or(fallback)
            }
        };
        let take_one = |joined: Result<FileBucketEntries, file_build::Crashed>| {
            if store.snapshot().epoch != epoch {
                return ControlFlow::Break(());
            }
            done_dirty += 1;
            let item = match joined {
                Ok(item) => item,
                Err(crashed) => {
                    log::error!(
                        "[rescan] 棋譜を組む仕事を包んだタスクが落ちた: {}",
                        crashed.error
                    );
                    unbuilt[crashed.job].clone()
                }
            };
            let path_str = item.0.path.clone();
            batch.push(item);
            if last_emit.elapsed() >= crate::search::announce::EMIT_INTERVAL {
                last_emit = std::time::Instant::now();
                emit(
                    &app,
                    EVT_INDEX_PROGRESS,
                    IndexProgressPayload {
                        current_path: path_str,
                        done_files: done_dirty,
                        total_files: dirty_count,
                    },
                );
            }
            ControlFlow::Continue(())
        };
        if file_build::run_in_parallel(
            pending.into_iter().zip(unbuilt.iter().cloned()),
            file_build::concurrency(),
            read_one,
            take_one,
        )
        .await
        .is_break()
        {
            return RescanOutcome::Superseded;
        }

        let wrote = batch.is_empty() || store.update_if_epoch(epoch, move |s| s.with_files(batch));
        if !wrote {
            log::warn!("[rescan] 索引が別の代に差し替わったので、差分の取り込みをやめる");
            return RescanOutcome::Superseded;
        }

        if !commit(&|s: &IndexSnapshot| s.with_state(StoreIndexState::Ready)) {
            return RescanOutcome::Superseded;
        }

        let mut g = self.inner.lock().await;
        if epoch != g.epoch {
            log::warn!("[rescan] 据え直されたので帳簿の書き戻しをやめる");
            return RescanOutcome::Superseded;
        }
        g.scan = next_scan;
        g.partially_unreadable = Some(partial);
        g.path_to_id = path_to_id;
        g.next_file_id = next_file_id;
        self.checkpoint_due.notify_one();
        RescanOutcome::Committed {
            partially_unreadable: partial,
        }
    }
}

async fn rescan_all(
    app: &AppHandle,
    store: &Arc<IndexStore>,
    epoch: u64,
    root: &Path,
    prev_scan: &ScanSnapshot,
) -> Result<(ScanSnapshot, ScanDiff, bool), RescanOutcome> {
    let scan_root = root.to_path_buf();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        scan_kifu_files(&scan_root, &ScanOptions::default())
    })
    .await;
    let scanned =
        match joined.unwrap_or_else(|e| Err(ScanError::Io(std::io::Error::other(e.to_string())))) {
            Ok(v) => v,
            Err(e) => {
                warn_scan_failed(app, store, epoch, root, &e, IndexSurvival::Kept);
                return Err(RescanOutcome::ScanFailed);
            }
        };

    let partial = scanned.is_partial();
    let unreadable = scanned.unreadable;
    let unknown_gaps = scanned.unknown_gaps;
    let mut next_scan = snapshot_from_records(root, scanned.files);
    let carried = carry_over_unreadable(prev_scan, &mut next_scan, &unreadable);
    let mut diff = diff_snapshot(prev_scan, &next_scan);

    warn_unreadable(
        app,
        store,
        epoch,
        &unreadable,
        unknown_gaps,
        &carried,
        IndexSurvival::Kept,
    );
    if unknown_gaps {
        for key in &diff.removed {
            if let Some(prev) = prev_scan.by_path.get(key) {
                next_scan.by_path.insert(key.clone(), prev.clone());
            }
        }
        diff.removed.clear();
    }
    log::debug!(
        "[rescan] 読めない場所の下から {} 件を引き継いだ",
        carried.len()
    );
    Ok((next_scan, diff, partial))
}

fn rescan_only(prev_scan: &ScanSnapshot, changed: &ChangedPaths) -> Option<ScanSnapshot> {
    let mut next = prev_scan.clone();
    for p in changed {
        if is_kifu_temp_file(p) {
            continue;
        }
        let key = path_key(p);
        let record = restat(prev_scan.by_path.get(&key)?)?;
        next.by_path.insert(key, record);
    }
    Some(next)
}

async fn build_one_file(
    app: &AppHandle,
    rec: &FileRecord,
    file_id: FileId,
    new_gen: u32,
) -> Option<FileBucketEntries> {
    let path_str = rec.path.to_string_lossy().to_string();
    let rec_cloned = rec.clone();

    let built = task::spawn_blocking(
            move || -> Result<(BucketEntries, Arc<NodeTable>, Vec<ScreenMessage>, bool), ScreenMessage> {
                let built = build_file_index(&rec_cloned, file_id, new_gen)?;
                Ok((
                    built.by_bucket,
                    built.node_table,
                    built.warns,
                    built.indexed,
                ))
            },
        )
        .await;

    let (by_bucket, node_table, warns, indexed) = match built {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => {
            emit(app, EVT_INDEX_WARN, IndexWarnPayload::file(path_str, e));
            return None;
        }
        Err(e) => {
            log::warn!("[rescan] 索引を組む仕事が落ちた（{path_str}）: {e}");
            emit(
                app,
                EVT_INDEX_WARN,
                IndexWarnPayload::file(path_str, build_failure()),
            );
            return None;
        }
    };

    for w in warns {
        emit(
            app,
            EVT_INDEX_WARN,
            IndexWarnPayload::file(path_str.clone(), w),
        );
    }

    Some((
        FileEntry {
            file_id,
            path: path_str,
            deleted: false,
            indexed,
            r#gen: new_gen,
        },
        node_table,
        by_bucket,
    ))
}

async fn pace_checkpoints<F, W>(due: &Notify, pace: CheckpointPace, mut write: F)
where
    F: FnMut() -> W,
    W: std::future::Future<Output = ()>,
{
    let mut written_at: Option<time::Instant> = None;
    loop {
        due.notified().await;
        wait_until_quiet(due, pace.quiet).await;
        if let Some(at) = written_at {
            time::sleep_until(at + pace.min_interval).await;
        }
        write().await;
        written_at = Some(time::Instant::now());
    }
}

async fn wait_until_quiet(due: &Notify, quiet: Duration) {
    loop {
        tokio::select! {
            _ = due.notified() => continue,
            _ = time::sleep(quiet) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::snapshot::Restart;

    #[test]
    fn rechecking_a_rewritten_kifu_matches_a_full_rescan() {
        let ws = test_support::dir::temp_dir("recheck-one");
        let ws = ws.canonicalize().expect("揃えられない");
        std::fs::create_dir_all(ws.join("2026")).expect("作れない");
        let a = ws.join("2026/a.kif");
        std::fs::write(&a, "1").expect("書けない");
        std::fs::write(ws.join("b.csa"), "1").expect("書けない");
        let full = |ws: &Path| {
            let scanned = scan_kifu_files(ws, &ScanOptions::default()).expect("走査できない");
            snapshot_from_records(ws, scanned.files)
        };
        let prev = full(&ws);

        std::fs::write(&a, "12345").expect("書けない");
        let changed: ChangedPaths = [a.clone(), a.with_extension("kif.tmp")].into();
        let only = rescan_only(&prev, &changed).expect("書き換えだけなのに全件へ回した");

        let all = full(&ws);
        let records = |snap: &ScanSnapshot| {
            let mut v: Vec<_> = snap
                .by_path
                .iter()
                .map(|(k, r)| (k.clone(), r.size, r.mtime_ms))
                .collect();
            v.sort();
            v
        };
        assert_eq!(records(&only), records(&all));
        assert_eq!(diff_snapshot(&prev, &only).modified.len(), 1);
        let _ = std::fs::remove_dir_all(&ws);
    }

    #[test]
    fn anything_but_a_rewrite_falls_back_to_a_full_rescan() {
        let ws = test_support::dir::temp_dir("recheck-fallback");
        let ws = ws.canonicalize().expect("揃えられない");
        let a = ws.join("a.kif");
        std::fs::write(&a, "1").expect("書けない");
        let gone = ws.join("gone.kif");
        std::fs::write(&gone, "1").expect("書けない");
        let scanned = scan_kifu_files(&ws, &ScanOptions::default()).expect("走査できない");
        let prev = snapshot_from_records(&ws, scanned.files);
        std::fs::remove_file(&gone).expect("消せない");
        std::fs::write(ws.join("new.kif"), "1").expect("書けない");
        std::fs::create_dir(ws.join("D")).expect("作れない");

        for other in [ws.join("new.kif"), gone.clone(), ws.join("D"), ws.clone()] {
            let changed: ChangedPaths = [a.clone(), other.clone()].into();
            assert!(rescan_only(&prev, &changed).is_none(), "{other:?}");
        }
        let _ = std::fs::remove_dir_all(&ws);
    }

    fn ledger() -> ProjectManager {
        ProjectManager::new()
    }

    #[tokio::test]
    async fn a_build_from_a_previous_project_does_not_take_the_ledger_back() {
        let pm = ledger();

        assert!(
            pm.install_after_full_build(
                2,
                PathBuf::from("/b"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await,
            "新しい代の構築を据えていない"
        );
        assert!(
            !pm.install_after_full_build(
                1,
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await,
            "据え直された後の構築が帳簿を奪い返した"
        );

        let g = pm.inner.lock().await;
        assert_eq!(g.epoch, 2, "帳簿の代が古い方へ戻っている");
        assert_eq!(
            g.root_dir.as_deref(),
            Some(Path::new("/b")),
            "帳簿のルートが前のプロジェクトのものになっている"
        );
    }

    #[tokio::test]
    async fn the_same_project_can_install_twice() {
        let pm = ledger();
        assert!(
            pm.install_after_full_build(
                3,
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await
        );
        assert!(
            pm.install_after_full_build(
                3,
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                9
            )
            .await,
            "同じ代の据え直しを弾いている"
        );
        assert_eq!(pm.inner.lock().await.next_file_id, 9);
    }

    #[tokio::test(start_paused = true)]
    async fn a_new_notice_restarts_the_quiet_wait() {
        let due = Arc::new(Notify::new());
        let quiet = Duration::from_secs(10);
        let started = time::Instant::now();

        let poke = due.clone();
        tokio::spawn(async move {
            time::sleep(Duration::from_secs(6)).await;
            poke.notify_one();
        });
        wait_until_quiet(&due, quiet).await;

        assert_eq!(
            started.elapsed(),
            Duration::from_secs(16),
            "途中の知らせで静けさを数え直していない"
        );
    }

    async fn installed(ledger_epoch: impl FnOnce(u64) -> u64) -> (ProjectManager, IndexStore, u64) {
        let store = IndexStore::default();
        let epoch = store.restart(Restart::Building);
        let pm = ledger();
        assert!(
            pm.install_after_full_build(
                ledger_epoch(epoch),
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await
        );
        (pm, store, epoch)
    }

    #[tokio::test(start_paused = true)]
    async fn a_checkpoint_waits_for_the_rescan_in_progress() {
        let (pm, store, epoch) = installed(|e| e).await;
        let pm = Arc::new(pm);
        let store = Arc::new(store);

        let rescanning = pm.one_at_a_time.lock().await;
        let taking = {
            let (pm, store) = (pm.clone(), store.clone());
            tokio::spawn(async move { pm.checkpoint_of(&store, epoch).await.is_some() })
        };
        time::sleep(Duration::from_secs(60)).await;
        assert!(!taking.is_finished(), "取り込みの最中に一式を取った");

        drop(rescanning);
        assert!(
            taking.await.expect("落ちた"),
            "取り込みの後に一式を取れない"
        );
    }

    #[tokio::test]
    async fn a_checkpoint_is_not_taken_when_the_ledger_and_the_index_differ() {
        let (pm, store, epoch) = installed(|e| e).await;
        assert!(pm.checkpoint_of(&store, epoch).await.is_some());

        let rebuilt = store.restart(Restart::Building);
        assert!(
            pm.checkpoint_of(&store, epoch).await.is_none(),
            "索引が作り直された後に、古い代の一式を取った"
        );
        assert!(
            pm.checkpoint_of(&store, rebuilt).await.is_none(),
            "帳簿がまだ前の代なのに、新しい索引と組にした"
        );

        let (ahead, store, epoch) = installed(|e| e + 1).await;
        assert!(
            ahead.checkpoint_of(&store, epoch).await.is_none(),
            "帳簿が別の代なのに、索引と組にした"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn checkpoints_wait_for_quiet_and_keep_their_distance() {
        let due = Arc::new(Notify::new());
        let pace = CheckpointPace {
            quiet: Duration::from_secs(10),
            min_interval: Duration::from_secs(300),
        };
        let started = time::Instant::now();
        let written = Arc::new(std::sync::Mutex::new(Vec::<Duration>::new()));

        let (d, w) = (due.clone(), written.clone());
        let writer = tokio::spawn(async move {
            pace_checkpoints(&d, pace, || {
                let w = w.clone();
                async move { w.lock().expect("毒").push(started.elapsed()) }
            })
            .await;
        });

        due.notify_one();
        time::sleep(Duration::from_secs(20)).await;
        due.notify_one();
        time::sleep(Duration::from_secs(400)).await;
        writer.abort();

        assert_eq!(
            *written.lock().expect("毒"),
            vec![Duration::from_secs(10), Duration::from_secs(310)],
            "静けさか最短の間を守っていない"
        );
    }
}
