//! OS の監視（FSEvents・inotify・ReadDirectoryChangesW）が実際に知らせるパスが、ツリーのパスと
//! 文字列で一致すること。
//!
//! `watch.rs` のほかのテストは知らせを手で組むので、OS が返すパスの形（macOS の `/private/var`、
//! Windows の区切りと大文字小文字）が食い違っても通る。食い違うと、保存のたびにツリーが全体を読み直し、
//! 局面検索の索引は全件を走査する。モジュールの名前に `windows` を入れて、CI の `Tests on Windows` にも選ばせる

use super::*;
use std::sync::mpsc;
use std::time::Instant;

use crate::workspace::tree::walk_from;

/// 監視を登録してから保存するまで待つ時間。この間に来た知らせは、テストの準備で作ったフォルダと棋譜の
/// もの（FSEvents は登録の少し前の変化も知らせる）なので捨てる
pub(super) const SETTLE: Duration = Duration::from_millis(1000);
/// 知らせがこの間来なければ、保存の知らせは出尽くしたとみなす
const QUIET_FOR: Duration = Duration::from_millis(1500);
/// 知らせが来続けても、ここで打ち切る
const GIVE_UP: Duration = Duration::from_secs(10);

/// `rx` から、`QUIET_FOR` の間何も来なくなるまで集める
pub(super) fn collect_until_quiet(rx: &mpsc::Receiver<PathBuf>) -> ChangedPaths {
    let mut changed = ChangedPaths::new();
    let started = Instant::now();
    while started.elapsed() < GIVE_UP {
        match rx.recv_timeout(QUIET_FOR) {
            Ok(p) => {
                changed.insert(p);
            }
            Err(_) if !changed.is_empty() => break,
            Err(_) => {}
        }
    }
    changed
}

/// ツリーに載った棋譜を保存しても、ツリーの形は変わらないと判定される。
/// 監視のルートは `start` と同じく、ルートを解いた形（`plain_root`）で登録する
#[test]
fn saving_a_listed_kifu_does_not_reshape_the_tree_with_real_os_events() {
    let ws = test_support::dir::temp_dir("watch-os-events");
    std::fs::create_dir_all(ws.join("sub")).expect("作れない");
    std::fs::write(ws.join("sub").join("a.kif"), "手合割：平手\n").expect("書けない");

    let root = plain_root(&ws).expect("ルートを解けない");
    let tree = walk_from(&ws).expect("ツリーを歩けない");
    let mut listed = Listed::default();
    collect_listed(&tree, &mut listed);
    let saved = root.join("sub").join("a.kif");
    assert!(
        listed.kifu.contains(&saved),
        "ツリーの棋譜が、解いたワークスペースの下にない: {:?}",
        listed.kifu
    );

    let (tx, rx) = mpsc::channel();
    let watched_root = root.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in paths_to_mark_dirty(ev, &watched_root) {
                if !is_outside_the_tree(&p) {
                    let _ = tx.send(p);
                }
            }
        }
    })
    .expect("監視を作れない");
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .expect("監視を登録できない");
    std::thread::sleep(SETTLE);
    while rx.try_recv().is_ok() {}

    ::fs::write::atomic_write(&saved, "手合割：平手\n▲7六歩\n".as_bytes()).expect("書けない");
    let changed = collect_until_quiet(&rx);

    assert!(
        changed.contains(&saved),
        "保存した棋譜を、ツリーと同じ文字列で知らせていない: {changed:?}"
    );
    assert!(
        !may_change_tree(&changed, Some(&listed), Some(&root)),
        "保存しただけで、ツリーの形が変わったと判定した: {changed:?}"
    );
    drop(watcher);
    let _ = std::fs::remove_dir_all(&ws);
}
