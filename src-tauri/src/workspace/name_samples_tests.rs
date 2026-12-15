//! 名前の見本帳（`test_support::names`）を、ツリー・root の検査・書き込みに当てる。
//!
//! 3つの OS の CI で流す。モジュールの名前に `windows` を入れて、CI の `Tests on Windows` にも選ばせる。
//! 見本はどれも `atomic_write` で作るので、作れなかった見本は、保存が OS に断られたときの形を見ることになる

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use ::fs::error::FsErrorCode;
use ::fs::path::{is_kifu_file, resolved_spelling};
use ::fs::write::atomic_write;
use test_support::names::{describe, make_samples, NameSample};

use super::guard::check_under_root;
use super::tree::walk_from;
use super::types::FileTreeNode;

type Made = Vec<(NameSample, io::Result<PathBuf>)>;

/// 見本を全部置いたワークスペース。ルートは、ツリーが歩くときと同じ形（`resolved_spelling`）
fn workspace_with_samples(tag: &str) -> (PathBuf, Made) {
    let ws = test_support::dir::temp_dir(tag);
    let root = resolved_spelling(&ws).expect("ルートを解けない");
    let made = make_samples(&root, atomic_write);
    (root, made)
}

fn rows(node: &FileTreeNode, out: &mut Vec<FileTreeNode>) {
    for child in node.children.iter().flatten() {
        out.push(child.clone());
        rows(child, out);
    }
}

/// `dir` の下のファイルを全部、ディスクの名前のまま集める
fn files_on_disk(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).expect("一覧を読めない").flatten() {
        let path = entry.path();
        if entry.file_type().expect("種別を読めない").is_dir() {
            files_on_disk(&path, out);
        } else {
            out.push(path);
        }
    }
}

/// 作れなかった名前は、OS の理由（エラーの番号）つきで断られ、書きかけの一時ファイルを残さない
#[test]
fn a_name_the_os_cannot_make_is_refused_with_its_reason() {
    let (root, made) = workspace_with_samples("name-samples-refused");
    eprintln!("{}", describe(&made));

    for (sample, result) in &made {
        if let Err(e) = result {
            assert!(
                e.raw_os_error().is_some(),
                "{} が OS の理由なしで断られた: {e:?}",
                sample.label
            );
        }
    }
    let mut files = Vec::new();
    files_on_disk(&root, &mut files);
    let leftovers: Vec<_> = files
        .iter()
        .filter(|p| p.extension().is_some_and(|ext| ext == "tmp"))
        .collect();
    assert!(
        leftovers.is_empty(),
        "一時ファイルが残った: {leftovers:?}\n{}",
        describe(&made)
    );

    let _ = fs::remove_dir_all(&root);
}

/// ディスクの別々の名前が、ツリーで同じ鍵（`path`）にならない。
///
/// 画面は `path` で行を見分け（React の `key`、開いている棋譜の突き合わせ）、操作のときにそのまま送り返す。
/// 鍵が重なると、2つの行が1つの棋譜として扱われる
#[test]
fn no_two_names_on_disk_share_one_key_in_the_tree() {
    let (root, made) = workspace_with_samples("name-samples-keys");
    #[cfg(target_os = "linux")]
    assert!(
        made.iter()
            .filter(|(s, _)| s.label.starts_with("UTF-8 でない"))
            .all(|(_, result)| result.is_ok()),
        "UTF-8 でない名前の見本が断られ、鍵が重なる組を見ていない\n{}",
        describe(&made)
    );

    let tree = walk_from(&root).expect("ツリーを歩けない");
    let mut all = Vec::new();
    rows(&tree, &mut all);
    let mut seen = HashSet::new();
    let shared: Vec<_> = all
        .iter()
        .map(|row| &row.path)
        .filter(|path| !seen.insert(*path))
        .collect();

    assert!(
        shared.is_empty(),
        "同じ鍵の行がある: {shared:?}\n{}",
        describe(&made)
    );

    let _ = fs::remove_dir_all(&root);
}

/// ディスクの棋譜はどれも、ツリーのどれかの行の鍵と同じ文字列で表される。行の鍵を送り返すと、
/// その名前の棋譜に届くか、名前を読めないとして断られる。
///
/// 行の数とディスクの数は比べない。UTF-8 でない名前は、ほかの名前と同じ文字列に化けると1行にまとまる
#[test]
fn every_kifu_on_disk_is_reached_through_a_key_or_refused_as_unreadable() {
    let (root, made) = workspace_with_samples("name-samples-reach");
    let written: HashSet<Vec<u8>> = made
        .iter()
        .filter(|(_, result)| result.is_ok())
        .map(|(sample, _)| sample.contents())
        .collect();

    let tree = walk_from(&root).expect("ツリーを歩けない");
    let mut all = Vec::new();
    rows(&tree, &mut all);
    let keys: HashSet<String> = all
        .iter()
        .filter(|row| !row.is_dir)
        .map(|row| row.path.clone())
        .collect();
    let mut files = Vec::new();
    files_on_disk(&root, &mut files);
    let spelled: HashSet<String> = files
        .iter()
        .filter(|p| is_kifu_file(p))
        .map(|p| p.to_string_lossy().to_string())
        .collect();
    assert_eq!(
        keys,
        spelled,
        "ツリーの鍵とディスクの棋譜が食い違う\n{}",
        describe(&made)
    );

    for key in &keys {
        let sent_back = Path::new(key);
        match check_under_root(Some(root.clone()), sent_back) {
            Ok(()) => {
                let read = fs::read(sent_back)
                    .unwrap_or_else(|e| panic!("鍵 {key} で読めない: {e}\n{}", describe(&made)));
                assert!(
                    written.contains(&read),
                    "鍵 {key} が、見本のどれでもない中身に届いた: {:?}",
                    String::from_utf8_lossy(&read)
                );
            }
            Err(e) if matches!(e.code, FsErrorCode::UnreadableName) => assert!(
                key.contains(char::REPLACEMENT_CHARACTER),
                "置き換え文字の無い鍵 {key} を、名前を読めないとして断った"
            ),
            Err(e) => panic!("鍵 {key} が {:?} で断られた: {}", e.code, e.message),
        }
    }

    let _ = fs::remove_dir_all(&root);
}

/// 行の大きさは、その行の鍵が届く棋譜の大きさ。置き換え文字に化けた名前と、置き換え文字そのものの名前が
/// 同じ鍵になるとき、行がどちらのファイルの属性を持つかで、開いた棋譜と一覧の表示が食い違わない
#[test]
fn a_row_describes_the_kifu_its_key_reaches() {
    let (root, made) = workspace_with_samples("name-samples-row");

    let tree = walk_from(&root).expect("ツリーを歩けない");
    let mut all = Vec::new();
    rows(&tree, &mut all);
    for row in all.iter().filter(|row| !row.is_dir) {
        let sent_back = Path::new(&row.path);
        if check_under_root(Some(root.clone()), sent_back).is_err() {
            continue;
        }
        let reached = fs::metadata(sent_back).expect("鍵で届かない").len();
        assert_eq!(
            row.size,
            Some(reached),
            "行 {} の大きさが、鍵の届く棋譜と違う\n{}",
            row.path,
            describe(&made)
        );
    }

    let _ = fs::remove_dir_all(&root);
}

/// Windows で `\\?\` を付けたルートから歩いても、行の鍵は `\\?\` を持たず、送り返すと見本の棋譜に届く
#[cfg(windows)]
#[test]
fn windows_a_verbatim_root_gives_plain_keys_that_reach_the_kifu() {
    let (root, made) = workspace_with_samples("name-samples-verbatim");
    let written: HashSet<Vec<u8>> = made
        .iter()
        .filter(|(_, result)| result.is_ok())
        .map(|(sample, _)| sample.contents())
        .collect();
    let verbatim = PathBuf::from(format!(r"\\?\{}", root.display()));

    let tree = walk_from(&verbatim).expect("ツリーを歩けない");
    let mut all = Vec::new();
    rows(&tree, &mut all);
    let files: Vec<_> = all.iter().filter(|row| !row.is_dir).collect();
    assert!(!files.is_empty(), "棋譜の行が無い\n{}", describe(&made));
    for row in files {
        assert!(
            !row.path.starts_with(r"\\?\"),
            r"鍵に `\\?\` が残った: {}",
            row.path
        );
        let read =
            fs::read(&row.path).unwrap_or_else(|e| panic!("鍵 {} で読めない: {e}", row.path));
        assert!(
            written.contains(&read),
            "鍵 {} が見本でない中身に届いた",
            row.path
        );
    }

    let _ = fs::remove_dir_all(&root);
}

/// ファイルへの symlink を張る。張れなければ、CI では落とし、手元では `false` を返す。
///
/// Windows は開発者モードか管理者の権限が要る。CI の runner は張れるので、張れないまま飛ばすと
/// Windows で symlink の保存を1度も見ていないのに緑になる
fn symlink_file_or_fail_in_ci(target: &Path, link: &Path) -> bool {
    #[cfg(unix)]
    let made = std::os::unix::fs::symlink(target, link);
    #[cfg(windows)]
    let made = std::os::windows::fs::symlink_file(target, link);
    match made {
        Ok(()) => true,
        Err(e) if std::env::var_os("CI").is_some() => panic!("CI で symlink を張れない: {e}"),
        Err(_) => false,
    }
}

/// 見本の名前の棋譜を指す symlink に保存すると、リンク先の中身が変わり、symlink はリンクのまま残る
#[test]
fn saving_through_a_symlink_rewrites_each_sample_and_keeps_the_link() {
    let ws = test_support::dir::temp_dir("name-samples-symlink");
    let root = resolved_spelling(&ws).expect("ルートを解けない");
    let made = make_samples(&root.join("targets"), atomic_write);

    let mut saved = 0;
    for (i, (sample, result)) in made.iter().enumerate() {
        let Ok(target) = result else { continue };
        if !is_kifu_file(target) {
            continue;
        }
        let link = root.join(format!("link-{i}.kif"));
        if !symlink_file_or_fail_in_ci(target, &link) {
            return; // symlink を張れない手元の環境（Windows の既定）
        }
        let new = format!("保存した: {}\n", sample.label).into_bytes();

        atomic_write(&link, &new)
            .unwrap_or_else(|e| panic!("{} を指すリンクに保存できない: {e}", sample.label));

        assert_eq!(
            fs::read(target).expect("リンク先を読めない"),
            new,
            "{} のリンク先が古いまま",
            sample.label
        );
        assert!(
            fs::symlink_metadata(&link).is_ok_and(|m| m.file_type().is_symlink()),
            "{} を指すリンクが普通のファイルになった",
            sample.label
        );
        saved += 1;
    }
    assert!(saved > 0, "どの見本にも保存していない\n{}", describe(&made));
    let mut files = Vec::new();
    files_on_disk(&root, &mut files);
    assert!(
        files
            .iter()
            .all(|p| p.extension().is_none_or(|ext| ext != "tmp")),
        "一時ファイルが残った: {files:?}"
    );

    let _ = fs::remove_dir_all(&root);
}
