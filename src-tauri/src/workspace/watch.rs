//! ワークスペースの監視。変わったパスを、ツリーへの合図と、局面検索の索引への知らせに分けて渡す。
//!
//! **索引を待たない。** ワークスペースを開いた時（`open_project` の入口）に動かす。
//! 索引の準備や組み直しの間も、ツリーへの合図は出る。
//! 索引は自分の準備ができた時に [`WorkspaceWatch::feed_index`] でチャネルを登録する。
//! それより前の変化は索引に届かない。復元の経路は登録の後に全件を走査するので拾うが、
//! 全件構築の経路は拾わず、その棋譜が次に変わるまで索引は古い（`docs/state-transitions/search.md`）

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

/// 変化が止んでから知らせるまで待つ時間。棋譜を1回保存すると、監視は6回ほど鳴る
pub const QUIET: Duration = Duration::from_millis(800);

/// 最初の変化から知らせるまでに待つ最長の時間。
///
/// 静かになるのを待つだけだと、0.8秒より短い間隔で書き込みが続く限り（大きなフォルダの複写、
/// 速い対局の記録）、ツリーにも索引にも何も届かない
pub const MAX_WAIT: Duration = Duration::from_secs(3);

/// 1回の知らせにまとめた、変わったパス
pub type ChangedPaths = HashSet<PathBuf>;

/// Tauri が持つ監視の持ち物。
#[derive(Default)]
pub struct WorkspaceWatch {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    /// 何回目に動かした監視か。作っている間に動かし直されたかを見分ける
    generation: u64,
    root: Option<PathBuf>,
    /// 捨てると監視が止まる
    watcher: Option<RecommendedWatcher>,
    debounce: Option<task::JoinHandle<()>>,
    /// 局面検索の索引へ知らせるチャネル。動かし直すと外す（前の索引へ新しいルートの変化を送らない）
    index: Option<UnboundedSender<ChangedPaths>>,
    /// 最後に画面へ返したツリー。変わったパスが、もうツリーに映っているかを見る
    /// `None` は、動かしてからまだ1度もツリーを返していない。何が映っているか分からないので、
    /// どの変化も合図にする（空のツリーと同じに扱うと、外で消した棋譜が合図にならない）
    listed: Option<Arc<Listed>>,
    /// 監視がエラーを返していない。返したら、変更を取りこぼしているかもしれない
    healthy: Arc<AtomicBool>,
    /// いまのルートの監視を作れなかった。作っている最中（`watcher` がまだ無い）と分ける
    start_failed: bool,
}

impl Inner {
    /// 監視が在り、エラーを返していない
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

/// 監視が、あるルートの変化を拾えているか。画面はこれで、外の変化を待つか、自分で読み直すか、利用者に伝えるかを決める
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WatchStatus {
    /// 拾えている
    Watching,
    /// そのルートの監視をまだ作っていないか、作っている最中。拾えるかはまだ分からない
    Pending,
    /// 作れなかったか、エラーを返したか、止まった。ワークスペースを開き直すまで戻らない
    Lost,
}

/// ツリーに載せた棋譜とフォルダのパス
#[derive(Default)]
struct Listed {
    kifu: HashSet<PathBuf>,
    dirs: HashSet<PathBuf>,
}

impl WorkspaceWatch {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        // 中で落ちても、持っているのは置き換えるだけの値なので続けてよい
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// `root` の監視を動かす。動いていた監視と、索引へのチャネルは外す。
    ///
    /// 監視を作れなくても、ワークスペースは開ける。そのときツリーは、
    /// フォーカスが戻った時と自分の操作の後にしか読み直さない。
    /// 局面検索の索引は、ツリーを読み直すたびにルートの全体を読み直す（[`Self::on_tree_returned`]）。
    ///
    /// 終わったら、作れたかどうかに関わらず [`EVT_WORKSPACE_WATCH_CHANGED`] を送る。
    pub fn start<R: Runtime>(&self, app: &AppHandle<R>, root: &Path) -> Result<(), String> {
        let (generation, healthy) = self.begin(root);
        let started = self.attach(app, root, generation, healthy);
        self.finish(generation, &started);
        let _ = app.emit(EVT_WORKSPACE_WATCH_CHANGED, ());
        started
    }

    /// 前の監視を外し、`root` を覚える。代と、新しい監視が書く「エラーを返していない」を返す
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

    /// 作れなかったら、それを覚える。その間に動かし直されていたら、新しい方に任せて何もしない
    fn finish(&self, generation: u64, started: &Result<(), String>) {
        let mut g = self.lock();
        if g.generation == generation && started.is_err() {
            g.start_failed = true;
        }
    }

    /// 監視が自分で止まったことを覚える。`generation` の監視がまだ動いていて、初めて止まったときだけ真を返す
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
        // **ツリーと走査と同じパスの文字列で見張る。** 知らせるパスは、ツリーに載せたパスと走査の帳簿の
        // 鍵に文字列で突き合わされる。ルートに symlink が挟まる（macOS の `/var` → `/private/var`）と、
        // 文字列が違うだけで全部の保存が「形の変化」になり、毎回全件を走査する
        let canonical = root.canonicalize().map_err(|e| e.to_string())?;
        let watched_root = plain_spelling(&canonical).into_owned();
        let (tx, rx) = mpsc::unbounded_channel::<PathBuf>();
        let lost_app = app.clone();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            match res {
                Ok(ev) => {
                    for p in paths_to_mark_dirty(ev, &watched_root) {
                        if !is_outside_the_tree(&p) {
                            let _ = tx.send(p);
                        }
                    }
                }
                // 取りこぼしたかもしれない。ルートを積んで、ツリーと索引に全体を読み直させる。
                // 以後はフォーカスが戻るたびにもツリーを読み直す（`status`）
                Err(e) => {
                    log::warn!("[watch] 監視がエラーを返した: {e}");
                    if healthy.swap(false, Ordering::Relaxed) {
                        let _ = lost_app.emit(EVT_WORKSPACE_WATCH_CHANGED, ());
                    }
                    let _ = tx.send(watched_root.clone());
                }
            }
        })
        .map_err(|e| e.to_string())?;
        // 再帰の監視の登録は、OS によってはフォルダの数だけ掛かる。ロックの外で登録する。
        // 途中で失敗した watcher は捨てる。notify 9.0.0 の inotify の実装は、上限に当たると
        // 登録できた分を戻さずにエラーを返すので、持ち続けると利用者の上限を使い切ったままになり、
        // ほかのアプリが監視を作れない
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
            // `tx` は watcher のコールバックだけが持つので、ループが終わるのは watcher が落ちたとき。
            // 外したときにも来うるが、そのときは代が進んでいて `mark_stopped` は何もしない
            if app.state::<WorkspaceWatch>().mark_stopped(generation) {
                log::warn!("[watch] 監視が止まった");
                let _ = app.emit(EVT_WORKSPACE_WATCH_CHANGED, ());
            }
        });

        let mut g = self.lock();
        // 作っている間に動かし直されていたら、新しい方を残す
        if g.generation != generation {
            debounce.abort();
            return Ok(());
        }
        g.watcher = Some(watcher);
        g.debounce = Some(debounce);
        Ok(())
    }

    /// 局面検索の索引へ知らせるチャネルを登録する。監視しているルートが `root` のときだけ登録し、登録したかを返す。
    ///
    /// 前のチャネルは外れる。外れた側の受け取りのループは、知らせが来なくなって終わる。
    pub fn feed_index(&self, root: &Path, index: UnboundedSender<ChangedPaths>) -> bool {
        let mut g = self.lock();
        if g.root.as_deref() != Some(root) {
            return false;
        }
        g.index = Some(index);
        true
    }

    /// 画面へ返すツリーを覚える。監視が変化を拾えていなければ、局面検索の索引にもルートの全体を読み直させる。
    ///
    /// `root` が監視のルートでなければ何もしない。拾えていないとき、ツリーはフォーカスが戻るたびに
    /// 読み直されるが、索引には監視のほかに変化を知る経路が無い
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

    /// `root` の変化を、監視がいま拾えているか。`root` が監視のルートでなければ [`WatchStatus::Pending`]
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
        // 変わったパスの数だけ stat を打つので、ロックの外で判定する
        let root = root.as_deref().and_then(plain_root);
        let reshaped = may_change_tree(&changed, listed.as_deref(), root.as_deref());
        // 索引より先に送る。ツリーは自分で全体を読み直すので、索引の組み直しを待たせる理由が無い
        if reshaped {
            let _ = app.emit(EVT_WORKSPACE_CHANGED, ());
        }
        if let Some(index) = index {
            let _ = index.send(changed);
        }
    }
}

/// 変わったパスを集め、静かになったか `max_wait` が経ったら `flush` へまとめて渡す。送り手が居なくなると終わる。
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

/// 監視とツリーが使うルートのパス（symlink を解いた形）。解けなければ `None`
fn plain_root(root: &Path) -> Option<PathBuf> {
    resolved_spelling(root).ok()
}

/// ツリーにも索引にも関わらないパスか（`.DS_Store`、棋譜でない文書、OS の帳簿とその下）。
///
/// 在るファイルだけを見る。消えたパスは、フォルダだったか分からないので関わる側に倒す
fn is_outside_the_tree(p: &Path) -> bool {
    p.components().any(|c| is_os_bookkeeping(c.as_os_str()))
        || p.is_file() && !is_kifu_file(p) && !is_kifu_temp_file(p)
}

/// 変わったパスの中に、最後に返したツリーとまだ食い違うものがあるか。
///
/// 食い違わなければ、ツリーはもう今のディスクを映しているので、合図を送らない。当たるのは2つ。
/// - 棋譜の保存。一時ファイル（`a.kif.tmp`）を書いて `a.kif` へ置き換える（`fs::write::atomic_write`）。
///   監視はそのたびに鳴るが、ツリーに載った棋譜はファイルのまま在る。送ると、1手指すたびにツリーが全体を読み直す
/// - アプリの中の操作（作る・改名・移動・削除）。画面は操作の後に自分で読み直すので、
///   監視が知らせる頃には、ツリーは操作の後の形になっている。送ると、同じツリーをもう1回読む
///
/// ルートは必ず食い違う側に倒す。取りこぼしの合図と、監視のエラーはルートを積む。
/// まだツリーを返していなければ（`listed` が `None`）、何でも食い違う側に倒す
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

/// `p` について、ツリーがディスクのとおりか。ツリーに出ないもの（棋譜でないファイル）は、出ていなければとおり
fn listed_as_on_disk(p: &Path, listed: &Listed) -> bool {
    match std::fs::metadata(p) {
        Ok(m) if m.is_dir() => listed.dirs.contains(p),
        Ok(m) if m.is_file() => listed.kifu.contains(p) || !is_kifu_file(p),
        Ok(_) => false,
        Err(_) => !listed.kifu.contains(p) && !listed.dirs.contains(p),
    }
}

/// `atomic_write` が棋譜の隣に置く一時ファイル（`a.kif.tmp`）か。
pub fn is_kifu_temp_file(p: &Path) -> bool {
    p.extension().is_some_and(|ext| ext == "tmp") && is_kifu_file(&p.with_extension(""))
}

/// 監視のイベントから、知らせに積むパス。
///
/// **取りこぼしの合図（`need_rescan`）はパスを持たないことがある。** OS のイベントの
/// バッファがあふれたときなどに出る。パスだけを拾うと合図ごと捨て、
/// 変更が索引に入らないまま黙って残るので、監視のルートを1件送って全件の走査を起こす。
fn paths_to_mark_dirty(ev: notify::Event, root: &Path) -> Vec<PathBuf> {
    // パスを持つ取りこぼしの合図もある（macOS はその下を読み直せと言うフォルダを載せる）。
    // そのフォルダが既にツリーに載っていると「映っている」と読むので、ルートも積む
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

    /// 変わったパスがもうツリーに映っていれば、合図を送らない。食い違うものが1つでもあれば送る
    #[test]
    fn only_paths_the_tree_does_not_show_yet_reshape_it() {
        let ws = temp_dir("tree-shape");
        let kept = ws.join("a.kif");
        std::fs::write(&kept, "").expect("書けない");
        let made = ws.join("made.kif"); // アプリで作り、読み直したツリーに載っている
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
            ws.join("a.kif.tmp"),   // 保存の一時ファイル
            made.clone(),           // アプリで作った棋譜
            ws.join("renamed.kif"), // アプリで改名して、もう無い元の名前
            dir.clone(),            // アプリで作ったフォルダ
            ws.join("memo.txt"),    // 消えた、棋譜でないファイル
        ] {
            assert!(
                !may_change_tree(&set(&[kept.clone(), shown.clone()]), Some(&listed), root),
                "{shown:?}"
            );
        }
        for reshaping in [
            ws.join("new.kif"),  // 外で足した棋譜（ツリーにまだ無い）
            ws.join("gone.kif"), // 外で消した棋譜（ツリーにあるがもう無い）
            ws.join("E"),        // 外で作ったフォルダ
            ws.clone(),          // 取りこぼしの合図で積んだルート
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
        // 動かしてからまだツリーを返していなければ、外で消した棋譜も合図にする
        assert!(may_change_tree(&set(&[ws.join("gone.kif")]), None, root));
        let _ = std::fs::remove_dir_all(&ws);
    }

    /// 監視が変化を拾えていないなら、ツリーを返すたびに索引にも全体を読み直させる。拾えていれば知らせない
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
        // `start` が監視を作れなかったとき（OS の監視の数の上限など）の形。ルートは覚え、監視は無い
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

    /// 監視を作れなかったときと、エラーを返した後は `Lost`。動いているときと、作っている最中は違う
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

        // 動かし直すと、前の失敗は忘れる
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

    /// 作っている間に動かし直されたら、古い回の失敗を新しい回に付けない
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

    /// 在る棋譜でないファイルは、入口で捨てる。消えたパスと棋譜とフォルダは捨てない
    #[test]
    fn a_file_that_is_not_kifu_is_dropped_at_the_entry() {
        let ws = temp_dir("entry");
        for name in [".DS_Store", "memo.txt", "a.kif", "a.kif.tmp"] {
            std::fs::write(ws.join(name), "").expect("書けない");
        }
        std::fs::create_dir(ws.join("2026.08")).expect("作れない");

        assert!(is_outside_the_tree(&ws.join(".DS_Store")));
        assert!(is_outside_the_tree(&ws.join("memo.txt")));
        // OS の帳簿は、消えたパスでも、その下のパスでも外
        assert!(is_outside_the_tree(&ws.join("._a.kif")));
        assert!(is_outside_the_tree(&ws.join("$RECYCLE.BIN").join("a.kif")));
        for kept in ["a.kif", "a.kif.tmp", "2026.08", "消えた.txt"] {
            assert!(!is_outside_the_tree(&ws.join(kept)), "{kept}");
        }
        let _ = std::fs::remove_dir_all(&ws);
    }

    /// 取りこぼしの合図は、パスが無くても全件の走査を起こす。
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

        // macOS はその下を読み直せと言うフォルダを載せて送る（notify の `MustScanSubDirs`）
        let rescan_below = notify::Event::new(EventKind::Other)
            .set_flag(Flag::Rescan)
            .add_path(PathBuf::from("/ws/D"));
        assert!(paths_to_mark_dirty(rescan_below, root).contains(&root.to_path_buf()));
    }

    /// 知らせた時刻（始めからの経過）と、知らせたパスの数
    type Flushed = Arc<std::sync::Mutex<Vec<(Duration, usize)>>>;

    /// 知らせを集める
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

    /// 変化が止んだら、静けさの後に1回にまとめて知らせる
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

        // 最後の変化は 200ms の時点。そこから 800ms 静かだった
        assert_eq!(
            *flushed.lock().unwrap(),
            vec![(Duration::from_millis(1000), 3)]
        );
    }

    /// 0.8秒より短い間隔で書き込みが続いても、最初の変化から3秒で知らせる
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
