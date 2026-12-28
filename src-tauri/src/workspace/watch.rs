//! ワークスペースの監視。OS の通知をまとめる時間と、ファイルツリーの構成が変わったかどうかの判定を隠蔽する。
//!
//! 変更は、画面と局面検索の索引に別々に通知する。画面への通知は、索引の準備の完了を待たない。

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use ::fs::path::{is_kifu_file, is_os_bookkeeping, plain_spelling, resolved_spelling};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};
use tokio::{task, time};

use serde::Serialize;

use super::events::{EVT_WORKSPACE_CHANGED, EVT_WORKSPACE_WATCH_CHANGED};
use super::types::FileTreeNode;

/// 最後の変更から、変更を通知するまでの時間。この間に次の変更が発生した場合は、待機をやり直す。
pub const QUIET: Duration = Duration::from_millis(800);

/// 変更が続いている場合に、最初の変更から通知するまでの時間の上限。
pub const MAX_WAIT: Duration = Duration::from_secs(3);

/// 1回の通知に含まれる、変更されたパス。ワークスペースのルートを含む場合は、全体が変更された可能性がある。
pub type ChangedPaths = HashSet<PathBuf>;

/// 現在のワークスペースの監視。同時に監視するワークスペースは1つだけである。
#[derive(Default)]
pub struct WorkspaceWatch {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    generation: u64,
    root: Option<PathBuf>,
    watcher: Option<RecommendedWatcher>,
    debounce: Option<task::JoinHandle<()>>,
    index: Option<UnboundedSender<ChangedPaths>>,
    listed: Option<Arc<Listed>>,
    healthy: Arc<AtomicBool>,
    start_failed: bool,
}

impl Inner {
    fn catches_changes(&self) -> bool {
        self.watcher.is_some() && self.healthy.load(Ordering::Relaxed)
    }

    fn status(&self) -> WatchStatus {
        if self.catches_changes() {
            WatchStatus::Watching
        } else if self.start_failed || !self.healthy.load(Ordering::Relaxed) {
            WatchStatus::Lost
        } else {
            WatchStatus::Pending
        }
    }
}

/// 監視が、ワークスペースの変更を検出できるかどうか。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum WatchStatus {
    /// 変更を検出できる
    Watching,
    /// 監視を開始していない。または、開始の処理が完了していない
    Pending,
    /// 開始に失敗した、エラーが発生した、または停止した。もう一度 [`WorkspaceWatch::start`] を
    /// 呼び出すまで回復しない
    Lost,
}

#[derive(Default)]
struct Listed {
    kifu: HashSet<PathBuf>,
    dirs: HashSet<PathBuf>,
}

impl WorkspaceWatch {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// `root` の監視を開始する。前の監視と、`feed_index` で登録したチャネルは解除する。
    ///
    /// 成功した場合も、失敗した場合も、[`EVT_WORKSPACE_WATCH_CHANGED`] を発行する。
    /// tokio のランタイムの中で呼び出す。
    ///
    /// # エラー
    ///
    /// `root` のパスを解決できない場合と、OS が監視の登録を拒否した場合に、英語の文を返す。
    /// この場合も `root` は現在のワークスペースになり、`feed_index` と `on_tree_returned` を使用できる。
    pub fn start<R: Runtime>(&self, app: &AppHandle<R>, root: &Path) -> Result<(), String> {
        let (generation, healthy) = self.begin(root);
        let started = self.attach(app, root, generation, healthy);
        self.finish(generation, &started);
        let _ = app.emit(EVT_WORKSPACE_WATCH_CHANGED, ());
        started
    }

    fn begin(&self, root: &Path) -> (u64, Arc<AtomicBool>) {
        let mut g = self.lock();
        g.generation += 1;
        if let Some(h) = g.debounce.take() {
            h.abort();
        }
        g.watcher = None;
        g.index = None;
        g.listed = None;
        g.healthy = Arc::new(AtomicBool::new(true));
        g.start_failed = false;
        g.root = Some(root.to_path_buf());
        (g.generation, g.healthy.clone())
    }

    fn finish(&self, generation: u64, started: &Result<(), String>) {
        let mut g = self.lock();
        if g.generation == generation && started.is_err() {
            g.start_failed = true;
        }
    }

    fn mark_stopped(&self, generation: u64) -> bool {
        let g = self.lock();
        g.generation == generation && g.healthy.swap(false, Ordering::Relaxed)
    }

    fn attach<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        root: &Path,
        generation: u64,
        healthy: Arc<AtomicBool>,
    ) -> Result<(), String> {
        let canonical = root.canonicalize().map_err(|e| e.to_string())?;
        let watched_root = plain_spelling(&canonical).into_owned();
        let (tx, rx) = mpsc::unbounded_channel::<PathBuf>();
        let lost_app = app.clone();
        let mut watcher =
            notify::recommended_watcher(move |res: notify::Result<notify::Event>| match res {
                Ok(ev) => {
                    for p in paths_to_mark_dirty(ev, &watched_root) {
                        if !is_outside_the_tree(&p) {
                            let _ = tx.send(p);
                        }
                    }
                }
                Err(e) => {
                    log::warn!("[watch] 監視がエラーを返した: {e}");
                    if healthy.swap(false, Ordering::Relaxed) {
                        let _ = lost_app.emit(EVT_WORKSPACE_WATCH_CHANGED, ());
                    }
                    let _ = tx.send(watched_root.clone());
                }
            })
            .map_err(|e| e.to_string())?;
        // notify（9.0.1 で確認した）の inotify の実装は、監視の数の上限に達した場合に、
        // 登録済みの監視を解除しないでエラーを返す。`RecommendedWatcher` をドロップすると、
        // 登録済みの監視が解除される。
        watcher
            .watch(&plain_spelling(&canonical), RecursiveMode::Recursive)
            .map_err(|e| e.to_string())?;

        let app = app.clone();
        let debounce = task::spawn(async move {
            let flush_app = app.clone();
            debounce(rx, QUIET, MAX_WAIT, move |changed| {
                flush_app
                    .state::<WorkspaceWatch>()
                    .deliver(&flush_app, changed);
            })
            .await;
            if app.state::<WorkspaceWatch>().mark_stopped(generation) {
                log::warn!("[watch] 監視が止まった");
                let _ = app.emit(EVT_WORKSPACE_WATCH_CHANGED, ());
            }
        });

        let mut g = self.lock();
        if g.generation != generation {
            debounce.abort();
            return Ok(());
        }
        g.watcher = Some(watcher);
        g.debounce = Some(debounce);
        Ok(())
    }

    /// 変更されたパスを、局面検索の索引に送るチャネルを登録する。前のチャネルは解除する。
    /// 登録する前の変更は送らない。
    ///
    /// `root` が現在のワークスペースではない場合は、登録しないで `false` を返す。
    pub fn feed_index(&self, root: &Path, index: UnboundedSender<ChangedPaths>) -> bool {
        let mut g = self.lock();
        if g.root.as_deref() != Some(root) {
            return false;
        }
        g.index = Some(index);
        true
    }

    /// 画面に渡すファイルツリーを記録する。以後の変更は、このツリーと構成が異なる場合だけ、画面に通知する。
    ///
    /// 監視が変更を検出できない場合は、索引のチャネルに `root` を送り、全体を走査させる。
    /// `root` が現在のワークスペースではない場合は、何も実行しない。
    pub fn on_tree_returned(&self, root: &Path, tree: &FileTreeNode) {
        let mut listed = Listed::default();
        collect_listed(tree, &mut listed);
        let mut g = self.lock();
        if g.root.as_deref() != Some(root) {
            return;
        }
        g.listed = Some(Arc::new(listed));
        if g.catches_changes() {
            return;
        }
        if let Some(index) = &g.index {
            let _ = index.send([root.to_path_buf()].into());
        }
    }

    /// `root` の監視の状態を返す。`root` が現在のワークスペースではない場合は [`WatchStatus::Pending`] を返す。
    pub fn status(&self, root: &Path) -> WatchStatus {
        let g = self.lock();
        if g.root.as_deref() != Some(root) {
            return WatchStatus::Pending;
        }
        g.status()
    }

    fn deliver<R: Runtime>(&self, app: &AppHandle<R>, changed: ChangedPaths) {
        let (listed, root, index) = {
            let g = self.lock();
            (g.listed.clone(), g.root.clone(), g.index.clone())
        };
        let root = root.as_deref().and_then(plain_root);
        let reshaped = may_change_tree(&changed, listed.as_deref(), root.as_deref());
        if reshaped {
            let _ = app.emit(EVT_WORKSPACE_CHANGED, ());
        }
        if let Some(index) = index {
            let _ = index.send(changed);
        }
    }
}

async fn debounce<F>(
    mut rx: UnboundedReceiver<PathBuf>,
    quiet: Duration,
    max_wait: Duration,
    mut flush: F,
) where
    F: FnMut(ChangedPaths),
{
    const IDLE: Duration = Duration::from_secs(3600);
    let mut changed = ChangedPaths::new();
    let mut first_at: Option<time::Instant> = None;
    let sleep = time::sleep(IDLE);
    tokio::pin!(sleep);

    loop {
        tokio::select! {
            p = rx.recv() => {
                let Some(p) = p else { break };
                changed.insert(p);
                let now = time::Instant::now();
                let first = *first_at.get_or_insert(now);
                sleep.as_mut().reset((now + quiet).min(first + max_wait));
            }
            _ = &mut sleep => {
                if !changed.is_empty() {
                    flush(std::mem::take(&mut changed));
                }
                first_at = None;
                sleep.as_mut().reset(time::Instant::now() + IDLE);
            }
        }
    }
}

fn collect_listed(node: &FileTreeNode, out: &mut Listed) {
    let path = PathBuf::from(&node.path);
    if node.is_dir {
        out.dirs.insert(path);
    } else {
        out.kifu.insert(path);
    }
    for child in node.children.iter().flatten() {
        collect_listed(child, out);
    }
}

fn plain_root(root: &Path) -> Option<PathBuf> {
    resolved_spelling(root).ok()
}

fn is_outside_the_tree(p: &Path) -> bool {
    p.components().any(|c| is_os_bookkeeping(c.as_os_str()))
        || p.is_file() && !is_kifu_file(p) && !is_kifu_temp_file(p)
}

fn may_change_tree(changed: &ChangedPaths, listed: Option<&Listed>, root: Option<&Path>) -> bool {
    let Some(listed) = listed else {
        return !changed.is_empty();
    };
    changed.iter().any(|p| {
        if Some(p.as_path()) == root {
            return true;
        }
        !is_kifu_temp_file(p) && !listed_as_on_disk(p, listed)
    })
}

fn listed_as_on_disk(p: &Path, listed: &Listed) -> bool {
    match std::fs::metadata(p) {
        Ok(m) if m.is_dir() => listed.dirs.contains(p),
        Ok(m) if m.is_file() => listed.kifu.contains(p) || !is_kifu_file(p),
        Ok(_) => false,
        Err(_) => !listed.kifu.contains(p) && !listed.dirs.contains(p),
    }
}

/// `atomic_write` が棋譜の保存の途中で作成する一時ファイル（例: `a.kif.tmp`）の名前であるかどうかを返す。
pub fn is_kifu_temp_file(p: &Path) -> bool {
    p.extension().is_some_and(|ext| ext == "tmp") && is_kifu_file(&p.with_extension(""))
}

fn paths_to_mark_dirty(ev: notify::Event, root: &Path) -> Vec<PathBuf> {
    // notify の `need_rescan` は、OS が通知の一部を破棄したことを表す。inotify では、
    // イベントがパスを含まない。macOS の FSEvents（`MustScanSubDirs`）では、イベントが、
    // 走査し直すフォルダのパスを含む。
    let rescan = ev.need_rescan();
    let mut paths = ev.paths;
    if rescan {
        paths.push(root.to_path_buf());
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("obs-shogi-watch-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("作れない");
        dir
    }

    #[test]
    fn only_paths_the_tree_does_not_show_yet_reshape_it() {
        let ws = temp_dir("tree-shape");
        let kept = ws.join("a.kif");
        std::fs::write(&kept, "").expect("書けない");
        let made = ws.join("made.kif");
        std::fs::write(&made, "").expect("書けない");
        let dir = ws.join("D");
        std::fs::create_dir(&dir).expect("作れない");
        std::fs::write(ws.join("new.kif"), "").expect("書けない");
        std::fs::create_dir(ws.join("E")).expect("作れない");
        let listed = Listed {
            kifu: [kept.clone(), made.clone(), ws.join("gone.kif")].into(),
            dirs: [ws.clone(), dir.clone()].into(),
        };
        let set = |ps: &[PathBuf]| ps.iter().cloned().collect::<ChangedPaths>();
        let root = Some(ws.as_path());

        for shown in [
            ws.join("a.kif.tmp"),
            made.clone(),
            ws.join("renamed.kif"),
            dir.clone(),
            ws.join("memo.txt"),
        ] {
            assert!(
                !may_change_tree(&set(&[kept.clone(), shown.clone()]), Some(&listed), root),
                "{shown:?}"
            );
        }
        for reshaping in [
            ws.join("new.kif"),
            ws.join("gone.kif"),
            ws.join("E"),
            ws.clone(),
        ] {
            assert!(
                may_change_tree(
                    &set(&[kept.clone(), reshaping.clone()]),
                    Some(&listed),
                    root
                ),
                "{reshaping:?}"
            );
        }
        assert!(may_change_tree(&set(&[ws.join("gone.kif")]), None, root));
        let _ = std::fs::remove_dir_all(&ws);
    }

    #[test]
    fn the_index_rereads_the_whole_root_whenever_the_tree_is_returned_unwatched() {
        let ws = temp_dir("unwatched");
        let tree = FileTreeNode {
            id: "1".into(),
            name: "ws".into(),
            path: ws.to_string_lossy().into(),
            is_dir: true,
            children: None,
            truncated: false,
            last_modified: None,
            size: None,
            extension: None,
        };
        let watch = WorkspaceWatch::default();
        {
            let mut g = watch.lock();
            g.root = Some(ws.clone());
            g.healthy = Arc::new(AtomicBool::new(true));
        }
        let (tx, mut rx) = mpsc::unbounded_channel();
        assert!(watch.feed_index(&ws, tx));
        let whole_root: ChangedPaths = [ws.clone()].into();

        watch.on_tree_returned(&ws, &tree);
        assert_eq!(
            rx.try_recv().ok(),
            Some(whole_root.clone()),
            "監視が無いのに、索引はツリーを返した後も古いまま"
        );

        watch.lock().watcher = Some(notify::recommended_watcher(|_| {}).expect("作れない"));
        watch.on_tree_returned(&ws, &tree);
        assert!(
            rx.try_recv().is_err(),
            "監視が動いているのに、全体を読み直させた"
        );

        watch.lock().healthy.store(false, Ordering::Relaxed);
        watch.on_tree_returned(&ws, &tree);
        assert_eq!(
            rx.try_recv().ok(),
            Some(whole_root),
            "監視がエラーを返した後も、索引は古いまま"
        );
        let _ = std::fs::remove_dir_all(&ws);
    }

    #[test]
    fn the_status_is_lost_only_after_a_failed_start_or_an_error() {
        let ws = PathBuf::from("/ws");
        let other = PathBuf::from("/other");
        let watch = WorkspaceWatch::default();
        assert_eq!(watch.status(&ws), WatchStatus::Pending, "動かす前");

        let (generation, _) = watch.begin(&ws);
        assert_eq!(
            watch.status(&ws),
            WatchStatus::Pending,
            "作っている最中を、作れなかったと伝えた"
        );

        watch.finish(generation, &Err("OS file watch limit reached".into()));
        assert_eq!(
            watch.status(&ws),
            WatchStatus::Lost,
            "監視を作れなかったのに、画面は拾えていないと知らない"
        );
        assert_eq!(watch.status(&other), WatchStatus::Pending, "別のルート");

        let (generation, healthy) = watch.begin(&ws);
        assert_eq!(
            watch.status(&ws),
            WatchStatus::Pending,
            "前の回の失敗を、動かし直している最中にも伝えた"
        );
        watch.lock().watcher = Some(notify::recommended_watcher(|_| {}).expect("作れない"));
        watch.finish(generation, &Ok(()));
        assert_eq!(watch.status(&ws), WatchStatus::Watching);

        healthy.store(false, Ordering::Relaxed);
        assert_eq!(
            watch.status(&ws),
            WatchStatus::Lost,
            "監視がエラーを返した後も、画面は拾えていると思っている"
        );
    }

    #[test]
    fn a_failure_of_a_superseded_start_is_not_recorded() {
        let ws = PathBuf::from("/ws");
        let watch = WorkspaceWatch::default();
        let (stale, _) = watch.begin(&ws);
        let _ = watch.begin(&ws);

        watch.finish(stale, &Err("古い回".into()));
        assert_eq!(watch.status(&ws), WatchStatus::Pending);
    }

    #[test]
    fn a_watch_that_stops_by_itself_is_lost_and_told_once() {
        let ws = PathBuf::from("/ws");
        let watch = WorkspaceWatch::default();
        let (stale, _) = watch.begin(&ws);
        let (current, _) = watch.begin(&ws);

        assert!(
            !watch.mark_stopped(stale),
            "外した監視が止まっても、いまの監視のことではない"
        );
        assert_eq!(watch.status(&ws), WatchStatus::Pending);

        assert!(
            watch.mark_stopped(current),
            "初めて止まったら画面へ知らせる"
        );
        assert_eq!(watch.status(&ws), WatchStatus::Lost);
        assert!(
            !watch.mark_stopped(current),
            "同じ監視について2度は知らせない"
        );
    }

    #[test]
    fn a_file_that_is_not_kifu_is_dropped_at_the_entry() {
        let ws = temp_dir("entry");
        for name in [".DS_Store", "memo.txt", "a.kif", "a.kif.tmp"] {
            std::fs::write(ws.join(name), "").expect("書けない");
        }
        std::fs::create_dir(ws.join("2026.08")).expect("作れない");

        assert!(is_outside_the_tree(&ws.join(".DS_Store")));
        assert!(is_outside_the_tree(&ws.join("memo.txt")));
        assert!(is_outside_the_tree(&ws.join("._a.kif")));
        assert!(is_outside_the_tree(&ws.join("$RECYCLE.BIN").join("a.kif")));
        for kept in ["a.kif", "a.kif.tmp", "2026.08", "消えた.txt"] {
            assert!(!is_outside_the_tree(&ws.join(kept)), "{kept}");
        }
        let _ = std::fs::remove_dir_all(&ws);
    }

    #[test]
    fn a_rescan_signal_without_paths_marks_the_root() {
        use notify::event::{EventKind, Flag};
        let root = Path::new("/ws");

        let rescan = notify::Event::new(EventKind::Other).set_flag(Flag::Rescan);
        assert_eq!(paths_to_mark_dirty(rescan, root), vec![root.to_path_buf()]);

        let changed = notify::Event::new(EventKind::Any).add_path(PathBuf::from("/ws/a.kif"));
        assert_eq!(
            paths_to_mark_dirty(changed, root),
            vec![PathBuf::from("/ws/a.kif")]
        );

        let nothing = notify::Event::new(EventKind::Any);
        assert!(paths_to_mark_dirty(nothing, root).is_empty());

        let rescan_below = notify::Event::new(EventKind::Other)
            .set_flag(Flag::Rescan)
            .add_path(PathBuf::from("/ws/D"));
        assert!(paths_to_mark_dirty(rescan_below, root).contains(&root.to_path_buf()));
    }

    type Flushed = Arc<std::sync::Mutex<Vec<(Duration, usize)>>>;

    fn recorder() -> (Flushed, impl FnMut(ChangedPaths)) {
        let flushed = Arc::new(std::sync::Mutex::new(Vec::new()));
        let started = time::Instant::now();
        let sink = flushed.clone();
        (flushed, move |changed: ChangedPaths| {
            sink.lock()
                .unwrap()
                .push((started.elapsed(), changed.len()));
        })
    }

    #[tokio::test(start_paused = true)]
    async fn changes_are_delivered_once_after_the_quiet_wait() {
        let (tx, rx) = mpsc::unbounded_channel();
        let (flushed, flush) = recorder();
        let looping = tokio::spawn(debounce(rx, QUIET, MAX_WAIT, flush));

        for name in ["a.kif", "a.kif.tmp", "b.kif"] {
            tx.send(PathBuf::from(name)).unwrap();
            time::sleep(Duration::from_millis(100)).await;
        }
        time::sleep(Duration::from_secs(5)).await;
        drop(tx);
        looping.await.unwrap();

        assert_eq!(
            *flushed.lock().unwrap(),
            vec![(Duration::from_millis(1000), 3)]
        );
    }

    #[tokio::test(start_paused = true)]
    async fn steady_changes_are_delivered_within_the_max_wait() {
        let (tx, rx) = mpsc::unbounded_channel();
        let (flushed, flush) = recorder();
        let looping = tokio::spawn(debounce(rx, QUIET, MAX_WAIT, flush));

        for i in 0..20 {
            tx.send(PathBuf::from(format!("{i}.kif"))).unwrap();
            time::sleep(Duration::from_millis(500)).await;
        }
        drop(tx);
        looping.await.unwrap();

        let flushed = flushed.lock().unwrap();
        assert!(!flushed.is_empty(), "書き込みが続く間、1度も知らせていない");
        assert_eq!(flushed[0].0, MAX_WAIT, "最初の知らせが最長の待ちを超えた");
    }
}

#[cfg(test)]
#[path = "watch_os_events_tests.rs"]
mod os_events_including_windows;

#[cfg(test)]
#[path = "watch_name_samples_tests.rs"]
mod name_samples_including_windows;
