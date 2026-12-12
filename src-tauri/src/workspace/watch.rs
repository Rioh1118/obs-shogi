//! ワークスペースの監視。変わったパスを、ツリーへの合図と、局面検索の索引への知らせに分けて渡す。
//!
//! **索引を待たない。** ワークスペースを開いた時（`open_project` の入口）に動かす。
//! 索引の準備や組み直しの間も、ツリーへの合図は出る。
//! 索引は自分の準備ができた時に [`WorkspaceWatch::feed_index`] でチャネルを登録し、
//! それより前の変化は、登録した後の全件の走査が拾う。

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use ::fs::path::{is_kifu_file, plain_spelling};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};
use tokio::{task, time};

use super::events::EVT_WORKSPACE_CHANGED;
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
    /// 局面検索の索引へ知らせるチャネル。動かし直すと外す（前の索引へ新しい根の変化を送らない）
    index: Option<UnboundedSender<ChangedPaths>>,
    /// 最後に画面へ返したツリーに載っていた棋譜のパス。書き換えか、形の変化かを見分ける
    listed_kifu: HashSet<PathBuf>,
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
    pub fn start<R: Runtime>(&self, app: &AppHandle<R>, root: &Path) -> Result<(), String> {
        let generation = {
            let mut g = self.lock();
            g.generation += 1;
            if let Some(h) = g.debounce.take() {
                h.abort();
            }
            g.watcher = None;
            g.index = None;
            g.listed_kifu.clear();
            g.root = Some(root.to_path_buf());
            g.generation
        };

        // **ツリーと走査と同じパスの文字列で見張る。** 知らせるパスは、ツリーに載せたパスと走査の帳簿の
        // 鍵に文字列で突き合わされる。根に symlink が挟まる（macOS の `/var` → `/private/var`）と、
        // 文字列が違うだけで全部の保存が「形の変化」になり、毎回全件を走査する
        let canonical = root.canonicalize().map_err(|e| e.to_string())?;
        let watched_root = plain_spelling(&canonical).to_path_buf();
        let (tx, rx) = mpsc::unbounded_channel::<PathBuf>();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            if let Ok(ev) = res {
                for p in paths_to_mark_dirty(ev, &watched_root) {
                    if !is_outside_the_tree(&p) {
                        let _ = tx.send(p);
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;
        // 再帰の監視の登録は、OS によってはフォルダの数だけ掛かる。ロックの外で登録する
        watcher
            .watch(plain_spelling(&canonical), RecursiveMode::Recursive)
            .map_err(|e| e.to_string())?;

        let app = app.clone();
        let debounce = task::spawn(debounce(rx, QUIET, MAX_WAIT, move |changed| {
            app.state::<WorkspaceWatch>().deliver(&app, changed);
        }));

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

    /// 局面検索の索引へ知らせるチャネルを登録する。監視している根が `root` のときだけ登録し、登録したかを返す。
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

    /// 画面へ返すツリーに載せた棋譜を覚える。`root` を監視していなければ覚えない
    pub fn remember_listed(&self, root: &Path, tree: &FileTreeNode) {
        let mut listed = HashSet::new();
        collect_kifu_paths(tree, &mut listed);
        let mut g = self.lock();
        if g.root.as_deref() == Some(root) {
            g.listed_kifu = listed;
        }
    }

    fn deliver<R: Runtime>(&self, app: &AppHandle<R>, changed: ChangedPaths) {
        let (reshaped, index) = {
            let g = self.lock();
            (may_change_tree(&changed, &g.listed_kifu), g.index.clone())
        };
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

fn collect_kifu_paths(node: &FileTreeNode, out: &mut HashSet<PathBuf>) {
    if !node.is_dir {
        out.insert(PathBuf::from(&node.path));
    }
    for child in node.children.iter().flatten() {
        collect_kifu_paths(child, out);
    }
}

/// ツリーにも索引にも関わらないファイルか（`.DS_Store`、棋譜でない文書）。
///
/// 在るファイルだけを見る。消えたパスは、フォルダだったか分からないので関わる側に倒す
fn is_outside_the_tree(p: &Path) -> bool {
    p.is_file() && !is_kifu_file(p) && !is_kifu_temp_file(p)
}

/// 変わったパスの中に、ファイルツリーの形を変えうるものがあるか。
///
/// 棋譜を保存すると、一時ファイル（`a.kif.tmp`）を書いて `a.kif` へ置き換える
/// （`fs::write::atomic_write`）。監視はそのたびに鳴るが、ツリーの形は変わらない。
/// 送ると、1手指すたびにツリーが全体を走査し直す。
///
/// 変えないと言い切れるのは2つだけ。最後に返したツリーに載っていて、いまもファイルとして在る棋譜
/// （中身の書き換え）と、棋譜の一時ファイル（ツリーに出ない）。それ以外は変えうる側に倒す
/// ——新しい棋譜、消えた棋譜、フォルダ、取りこぼしの合図で積んだ根。
fn may_change_tree(changed: &ChangedPaths, listed_kifu: &HashSet<PathBuf>) -> bool {
    changed.iter().any(|p| {
        let rewritten = listed_kifu.contains(p) && p.is_file();
        !(rewritten || is_kifu_temp_file(p))
    })
}

/// `atomic_write` が棋譜の隣に置く一時ファイル（`a.kif.tmp`）か。
pub fn is_kifu_temp_file(p: &Path) -> bool {
    p.extension().is_some_and(|ext| ext == "tmp") && is_kifu_file(&p.with_extension(""))
}

/// 監視のイベントから、知らせに積むパス。
///
/// **取りこぼしの合図（`need_rescan`）はパスを持たないことがある。** OS のイベントの
/// バッファがあふれたときなどに出る。パスだけを拾うと合図ごと捨て、
/// 変更が索引に入らないまま黙って残るので、監視の根を1件送って全件の走査を起こす。
fn paths_to_mark_dirty(ev: notify::Event, root: &Path) -> Vec<PathBuf> {
    if ev.need_rescan() && ev.paths.is_empty() {
        return vec![root.to_path_buf()];
    }
    ev.paths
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

    /// 保存（一時ファイルを書いて置き換える）だけなら、ツリーの形は変わらない。
    /// 足した・消した・改名した・フォルダを作ったなら、変わりうる。
    #[test]
    fn only_a_rewrite_of_a_listed_kifu_leaves_the_tree_shape() {
        let ws = temp_dir("tree-shape");
        let kept = ws.join("a.kif");
        std::fs::write(&kept, "").expect("書けない");
        let dir = ws.join("D");
        std::fs::create_dir(&dir).expect("作れない");
        let listed: HashSet<PathBuf> = [kept.clone(), ws.join("gone.kif")].into();
        let set = |ps: &[PathBuf]| ps.iter().cloned().collect::<ChangedPaths>();

        let save = set(&[ws.join("a.kif.tmp"), kept.clone()]);
        assert!(!may_change_tree(&save, &listed));

        for reshaping in [
            ws.join("new.kif"),  // 外で足した棋譜（ツリーにまだ無い）
            ws.join("gone.kif"), // 外で消した棋譜（ツリーにあるがもう無い）
            dir.clone(),         // フォルダ
            ws.clone(),          // 取りこぼしの合図で積んだ根
            ws.join("x.tmp"),    // 棋譜の一時ファイルでない .tmp
        ] {
            assert!(
                may_change_tree(&set(&[kept.clone(), reshaping.clone()]), &listed),
                "{reshaping:?}"
            );
        }
        let _ = std::fs::remove_dir_all(&ws);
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
