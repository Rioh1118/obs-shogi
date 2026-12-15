//! 名前の見本帳（`test_support::names`）を、OS の監視（FSEvents・inotify・ReadDirectoryChangesW）に当てる。
//!
//! 監視が知らせるパスがツリーの鍵と文字列で食い違うと、外から足した棋譜を「もう映っている」と読み違えるか、
//! 保存のたびにツリーが全体を読み直す。UTF-8 でない名前の鍵は置き換え文字に化けていて、OS の知らせと
//! 一致しようがないので見ない（食い違うと読み直す側に倒れる）。
//! モジュールの名前に `windows` を入れて、CI の `Tests on Windows` にも選ばせる

use super::os_events_including_windows::{collect_until_quiet, SETTLE};
use super::*;
use std::sync::mpsc;

use ::fs::write::atomic_write;
use test_support::names::{describe, make_samples};

use crate::workspace::tree::walk_from;

/// `root` を監視し、ツリーに関わる変化のパスを流す。登録の前の変化の知らせは捨ててから返す
fn watch(root: &Path) -> (RecommendedWatcher, mpsc::Receiver<PathBuf>) {
    let (tx, rx) = mpsc::channel();
    let watched_root = root.to_path_buf();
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
        .watch(root, RecursiveMode::Recursive)
        .expect("監視を登録できない");
    std::thread::sleep(SETTLE);
    while rx.try_recv().is_ok() {}
    (watcher, rx)
}

fn listed_under(root: &Path) -> Listed {
    let tree = walk_from(root).expect("ツリーを歩けない");
    let mut listed = Listed::default();
    collect_listed(&tree, &mut listed);
    listed
}

fn spelled_in_utf8(p: &Path) -> bool {
    !p.to_string_lossy().contains(char::REPLACEMENT_CHARACTER)
}

/// 外のアプリが見本の名前の棋譜を足すと、監視は、その棋譜か、それを含むフォルダを、ツリーの鍵と同じ文字列で知らせる。
///
/// フォルダごと足すと、inotify はフォルダだけを知らせ、監視が中へ届く前に作られた棋譜は知らせない。
/// ツリーに無いフォルダの知らせでツリーは読み直されるので、中の棋譜も載る
#[test]
fn kifu_added_from_outside_are_reported_as_the_tree_spells_them() {
    let ws = test_support::dir::temp_dir("watch-name-samples-added");
    let root = plain_root(&ws).expect("ルートを解けない");
    let (watcher, rx) = watch(&root);

    let made = make_samples(&root, |path, data| {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, data)
    });
    let changed = collect_until_quiet(&rx);
    drop(watcher);

    let listed = listed_under(&root);
    let unreported: Vec<_> = listed
        .kifu
        .iter()
        .filter(|p| spelled_in_utf8(p))
        .filter(|p| {
            !p.ancestors()
                .take_while(|a| *a != root)
                .any(|a| changed.contains(a))
        })
        .collect();
    assert!(
        !listed.kifu.is_empty() && unreported.is_empty(),
        "棋譜も、それを含むフォルダも、ツリーの鍵の文字列で知らせていない: {unreported:?}\n知らせ: {changed:?}\n{}",
        describe(&made)
    );

    let _ = std::fs::remove_dir_all(&ws);
}

/// ツリーに載った見本の名前の棋譜を保存しても、ツリーの形は変わらないと判定される
#[test]
fn saving_listed_kifu_under_sample_names_does_not_reshape_the_tree() {
    let ws = test_support::dir::temp_dir("watch-name-samples-saved");
    let root = plain_root(&ws).expect("ルートを解けない");
    let made = make_samples(&root, atomic_write);
    let listed = listed_under(&root);
    let (watcher, rx) = watch(&root);

    let saved: Vec<_> = listed
        .kifu
        .iter()
        .filter(|p| spelled_in_utf8(p))
        .cloned()
        .collect();
    for p in &saved {
        atomic_write(p, "手合割：平手\n▲7六歩\n".as_bytes()).expect("書けない");
    }
    let changed = collect_until_quiet(&rx);
    drop(watcher);

    let unreported: Vec<_> = saved.iter().filter(|p| !changed.contains(*p)).collect();
    assert!(
        !saved.is_empty() && unreported.is_empty(),
        "保存した棋譜を、ツリーの鍵の文字列で知らせていない: {unreported:?}\n知らせ: {changed:?}\n{}",
        describe(&made)
    );
    assert!(
        !may_change_tree(&changed, Some(&listed), Some(&root)),
        "保存しただけで、ツリーの形が変わったと判定した: {changed:?}"
    );

    let _ = std::fs::remove_dir_all(&ws);
}
