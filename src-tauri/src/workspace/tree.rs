//! ワークスペースを走査して、ファイルツリーを構築する処理。表示しない項目、シンボリックリンク、
//! 走査の上限の扱いを隠蔽する。

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use ::fs::error::FsError;
use ::fs::path::{is_kifu_file, is_os_bookkeeping, is_under, lowercase_extension, plain_spelling};

use super::types::FileTreeNode;

const MAX_DEPTH: usize = 64;

const MAX_NODES: usize = 200_000;

struct Walk<'a> {
    canonical_root: &'a Path,
    followed: Vec<PathBuf>,
    depth: usize,
    budget: usize,
    next_id: usize,
}

fn build_file_tree_recursive(path: &Path, walk: &mut Walk) -> Result<FileTreeNode, FsError> {
    let metadata = fs::metadata(path).map_err(FsError::from)?;
    let is_dir = metadata.is_dir();

    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();

    let absolute_path = path.to_string_lossy().to_string();

    walk.next_id += 1;
    let mut node = FileTreeNode {
        id: walk.next_id.to_string(),
        name,
        path: absolute_path,
        is_dir,
        children: None,
        truncated: false,
        last_modified: metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs() as i64),
        size: if is_dir { None } else { Some(metadata.len()) },
        extension: if is_dir {
            None
        } else {
            lowercase_extension(path)
        },
    };

    if is_dir && walk.depth >= MAX_DEPTH {
        node.truncated = true;
    } else if is_dir {
        let mut children = Vec::new();

        // `fs::read_dir` が項目を返す順序は、OS とファイルシステムによって異なる。
        let mut entries: Vec<_> = fs::read_dir(path)
            .map_err(FsError::from)?
            .filter_map(Result::ok)
            .collect();
        entries.sort_by_cached_key(|entry| {
            let name = entry.file_name();
            (name.to_str().is_none(), name)
        });
        let mut shown_names = HashSet::new();

        for entry in entries {
            let child_path = entry.path();

            if is_os_bookkeeping(&entry.file_name()) {
                continue;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };

            let mut pushed = false;
            if file_type.is_symlink() {
                let Ok(resolved) = fs::canonicalize(&child_path) else {
                    continue;
                };
                if !is_under(walk.canonical_root, &resolved) {
                    continue;
                }
                if walk.followed.contains(&resolved) {
                    continue;
                }
                walk.followed.push(resolved);
                pushed = true;
            }

            let is_dir = if file_type.is_symlink() {
                child_path.is_dir()
            } else {
                file_type.is_dir()
            };
            if !is_dir && !is_kifu_file(&child_path) {
                if pushed {
                    walk.followed.pop();
                }
                continue;
            }

            if !shown_names.insert(entry.file_name().to_string_lossy().into_owned()) {
                if pushed {
                    walk.followed.pop();
                }
                continue;
            }

            if walk.budget == 0 {
                node.truncated = true;
                if pushed {
                    walk.followed.pop();
                }
                break;
            }

            walk.depth += 1;
            walk.budget -= 1;
            let built = build_file_tree_recursive(&child_path, walk);
            walk.depth -= 1;
            if pushed {
                walk.followed.pop();
            }
            match built {
                Ok(child_node) => children.push(child_node),
                Err(_) => continue,
            }
        }

        children.sort_by(|a, b| match (a.is_dir, b.is_dir) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a.name.cmp(&b.name),
        });

        if !children.is_empty() {
            node.children = Some(children);
        }
    }

    Ok(node)
}

/// `root_path` のフォルダを走査して、棋譜とフォルダのツリーを返す。
///
/// - 各階層の行は、フォルダ、棋譜の順に並べて、同じ種類の中では名前の昇順に並べる
/// - `path` は、シンボリックリンクを解決した `root_path` を基準にした文字列である。Windows の `\\?\` を含まない
/// - `root_path` の外を指すシンボリックリンクと、走査中の経路にあるフォルダを指すシンボリックリンクは除外する
/// - 読み取れない項目は、エラーにしないで除外する
/// - 上限（深さは `MAX_DEPTH`、行の数は `MAX_NODES`）に達したフォルダは、`truncated` を `true` にする
///
/// 同期で走査するので、非同期の処理からは `spawn_blocking` で呼び出す。
///
/// # エラー
///
/// `root_path` のパスを解決できない場合と、`root_path` のフォルダを読み取れない場合に返す。
pub fn walk_from(root_path: &Path) -> Result<FileTreeNode, FsError> {
    let canonical_path = root_path.canonicalize().map_err(FsError::from)?;
    let mut walk = Walk {
        canonical_root: &canonical_path,
        followed: vec![canonical_path.clone()],
        depth: 0,
        budget: MAX_NODES,
        next_id: 0,
    };
    build_file_tree_recursive(&plain_spelling(&canonical_path), &mut walk)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::read::fs_scan::{scan_kifu_files, ScanOptions};

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("obs-shogi-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[must_use]
    fn symlink_dir(target: &Path, link: &Path) -> bool {
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(target, link).expect("張れない");
            true
        }
        #[cfg(windows)]
        {
            std::os::windows::fs::symlink_dir(target, link).is_ok()
        }
    }

    fn walk_children(dir: &Path) -> Vec<FileTreeNode> {
        let root = fs::canonicalize(dir).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth: 0,
            budget: MAX_NODES,
            next_id: 0,
        };
        build_file_tree_recursive(&root, &mut walk)
            .expect("走査できない")
            .children
            .unwrap_or_default()
    }

    fn count_nodes(node: &FileTreeNode) -> usize {
        1 + node
            .children
            .as_deref()
            .unwrap_or_default()
            .iter()
            .map(count_nodes)
            .sum::<usize>()
    }

    #[test]
    fn a_symlink_pointing_at_itself_does_not_recurse_forever() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-tree-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("2026/08")).expect("作れない");

        if !symlink_dir(&tmp, &tmp.join("self")) {
            return;
        }

        let root = fs::canonicalize(&tmp).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth: 0,
            budget: MAX_NODES,
            next_id: 0,
        };

        let node = build_file_tree_recursive(&root, &mut walk).expect("走査できない");
        let children = node.children.expect("子が無い");

        assert!(children.iter().any(|c| c.name == "2026"));
        assert!(
            children.iter().all(|c| c.name != "self"),
            "自分を指す symlink を降りている"
        );

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn drops_a_symlink_that_escapes_the_root() {
        let base = temp_dir("escape");
        let ws = base.join("ws");
        fs::create_dir_all(ws.join("2026")).expect("作れない");
        fs::create_dir_all(base.join("outside/secret")).expect("作れない");
        if !symlink_dir(&base.join("outside"), &ws.join("escape")) {
            return;
        }

        let children = walk_children(&ws);

        assert!(children.iter().any(|c| c.name == "2026"));
        assert!(
            children.iter().all(|c| c.name != "escape"),
            "root の外へ出る symlink を残している"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_web_of_symlinks_does_not_blow_up_the_node_count() {
        let base = temp_dir("web");
        let ws = base.join("ws");
        let names = ["a0", "a1", "a2", "a3", "a4", "a5"];
        for name in names {
            fs::create_dir_all(ws.join(name)).expect("作れない");
        }
        for from in names {
            for to in names {
                if from == to {
                    continue;
                }
                if !symlink_dir(&ws.join(to), &ws.join(from).join(format!("to-{to}"))) {
                    return;
                }
            }
        }

        let root = fs::canonicalize(&ws).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth: 0,
            budget: 500,
            next_id: 0,
        };
        let node = build_file_tree_recursive(&root, &mut walk).expect("走査できない");

        assert!(count_nodes(&node) <= 501, "ノード数が抑えられていない");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn the_node_budget_counts_files_too() {
        let base = temp_dir("budget");
        let ws = base.join("ws");
        fs::create_dir_all(&ws).expect("作れない");
        for i in 0..40 {
            fs::write(ws.join(format!("{i:03}.kif")), "").expect("書けない");
        }

        let root = fs::canonicalize(&ws).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth: 0,
            budget: 10,
            next_id: 0,
        };
        let node = build_file_tree_recursive(&root, &mut walk).expect("走査できない");

        assert_eq!(
            count_nodes(&node),
            11,
            "予算を超えて積んでいる（自分 + 10）"
        );
        assert!(node.truncated, "打ち切ったことを返していない");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn an_empty_folder_at_the_budget_edge_is_not_marked_truncated() {
        let base = temp_dir("edge");
        let ws = base.join("ws");
        fs::create_dir_all(ws.join("empty")).expect("作れない");

        let root = fs::canonicalize(&ws).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth: 0,
            budget: 1,
            next_id: 0,
        };
        let node = build_file_tree_recursive(&root, &mut walk).expect("走査できない");

        let child = &node.children.as_deref().expect("子が無い")[0];
        assert_eq!(child.name, "empty");
        assert!(
            !child.truncated,
            "隠した行が無いのに打ち切りのフラグが立っている"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn truncation_falls_on_the_same_entries_every_time() {
        let base = temp_dir("stable");
        let ws = base.join("ws");
        fs::create_dir_all(&ws).expect("作れない");
        for i in 0..20 {
            fs::write(ws.join(format!("{i:03}.kif")), "").expect("書けない");
        }

        let names = |budget: usize| {
            let root = fs::canonicalize(&ws).expect("解決できない");
            let mut walk = Walk {
                canonical_root: &root,
                followed: vec![root.clone()],
                depth: 0,
                budget,
                next_id: 0,
            };
            build_file_tree_recursive(&root, &mut walk)
                .expect("走査できない")
                .children
                .unwrap_or_default()
                .into_iter()
                .map(|c| c.name)
                .collect::<Vec<_>>()
        };

        assert_eq!(names(5), names(5));
        assert_eq!(
            names(5),
            vec!["000.kif", "001.kif", "002.kif", "003.kif", "004.kif"]
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn plain_spelling_is_shared_by_the_tree_and_the_search() {
        let base = temp_dir("plain-spelling");
        fs::create_dir_all(&base).expect("作れない");
        fs::write(base.join("a.kif"), "").expect("書けない");

        let tree = walk_from(&base).expect("走査できない");
        let scanned = scan_kifu_files(&base, &ScanOptions::default()).expect("走査できない");

        let in_tree = tree.children.as_deref().expect("子が無い")[0].path.clone();
        let in_search = scanned.files[0].path.to_string_lossy().to_string();

        assert_eq!(in_tree, in_search, "ツリーと検索の綴りが違う");
        assert_eq!(
            Path::new(&tree.path),
            ::fs::path::resolved_spelling(&base).expect("解けない"),
            "設定のルートとツリーのルートのパスが違う"
        );
        assert!(
            !in_tree.starts_with(r"\\?\"),
            r"`\\?\` の綴りが画面まで届いている: {in_tree}"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn os_bookkeeping_is_left_out_of_the_tree_and_the_search() {
        let base = temp_dir("os-bookkeeping");
        fs::create_dir_all(base.join("$RECYCLE.BIN")).expect("作れない");
        fs::create_dir_all(base.join(".研究")).expect("作れない");
        for kifu in ["a.kif", "._a.kif", "$RECYCLE.BIN/b.kif", ".研究/c.kif"] {
            fs::write(base.join(kifu), "").expect("書けない");
        }

        let mut in_tree = Vec::new();
        fn collect(node: &FileTreeNode, out: &mut Vec<String>) {
            if !node.is_dir {
                out.push(node.name.clone());
            }
            for child in node.children.iter().flatten() {
                collect(child, out);
            }
        }
        collect(&walk_from(&base).expect("走査できない"), &mut in_tree);
        in_tree.sort();
        let mut in_search: Vec<String> = scan_kifu_files(&base, &ScanOptions::default())
            .expect("走査できない")
            .files
            .iter()
            .map(|f| {
                f.path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string()
            })
            .collect();
        in_search.sort();

        assert_eq!(in_tree, ["a.kif", "c.kif"]);
        assert_eq!(in_search, ["a.kif", "c.kif"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn keeps_a_symlink_that_stays_inside_the_root() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-tree-in-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("2026/08")).expect("作れない");

        if !symlink_dir(&tmp.join("2026/08"), &tmp.join("current")) {
            return;
        }

        let root = fs::canonicalize(&tmp).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth: 0,
            budget: MAX_NODES,
            next_id: 0,
        };

        let node = build_file_tree_recursive(&root, &mut walk).expect("走査できない");
        let children = node.children.expect("子が無い");

        assert!(
            children.iter().any(|c| c.name == "current"),
            "root の中で閉じた symlink を落としている"
        );

        let _ = fs::remove_dir_all(&tmp);
    }

    fn walk_at(dir: &Path, depth: usize) -> FileTreeNode {
        let root = fs::canonicalize(dir).expect("解決できない");
        let mut walk = Walk {
            canonical_root: &root,
            followed: vec![root.clone()],
            depth,
            budget: MAX_NODES,
            next_id: 0,
        };
        build_file_tree_recursive(&root, &mut walk).expect("走査できない")
    }

    #[test]
    fn the_depth_limit_stops_the_descent() {
        let ws = temp_dir("depth");
        fs::create_dir_all(ws.join("sub")).expect("作れない");
        fs::write(ws.join("sub/a.kif"), "").expect("書けない");

        let at_limit = walk_at(&ws, MAX_DEPTH);
        assert!(at_limit.truncated, "上限で打ち切っていない");
        assert!(at_limit.children.is_none(), "上限を超えて降りた");

        let before_limit = walk_at(&ws, MAX_DEPTH - 1);
        let sub = &before_limit.children.as_deref().expect("子が無い")[0];
        assert!(sub.truncated, "降りた先で深さを数えていない");
        assert!(sub.children.is_none(), "上限を超えて降りた");

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn folders_come_first_and_an_empty_folder_has_no_children() {
        let ws = temp_dir("order");
        fs::create_dir_all(ws.join("b")).expect("作れない");
        fs::write(ws.join("a.kif"), "").expect("書けない");
        fs::write(ws.join("c.kif"), "").expect("書けない");

        let children = walk_children(&ws);
        let names: Vec<_> = children.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["b", "a.kif", "c.kif"]);
        assert!(children[0].children.is_none(), "空のフォルダに子の欄がある");

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn every_row_of_one_walk_has_its_own_id() {
        let ws = temp_dir("ids");
        fs::create_dir_all(ws.join("a/b")).expect("作れない");
        fs::write(ws.join("a/b/x.kif"), "").expect("書けない");
        fs::write(ws.join("a/y.kif"), "").expect("書けない");
        fs::write(ws.join("z.kif"), "").expect("書けない");

        fn ids(node: &FileTreeNode, out: &mut Vec<String>) {
            out.push(node.id.clone());
            for child in node.children.iter().flatten() {
                ids(child, out);
            }
        }
        let mut all = Vec::new();
        ids(&walk_from(&ws).expect("歩ける"), &mut all);
        let distinct: std::collections::HashSet<_> = all.iter().collect();
        assert_eq!(all.len(), 6, "ルート・a・b・3つの棋譜");
        assert_eq!(distinct.len(), all.len(), "識別子が重なった: {all:?}");

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn a_file_row_carries_its_size_extension_and_time() {
        let ws = temp_dir("attrs");
        fs::create_dir_all(ws.join("2026.08")).expect("作れない");
        fs::write(ws.join("A.KIF"), "12345").expect("書けない");

        let children = walk_children(&ws);
        let sub = children
            .iter()
            .find(|c| c.name == "2026.08")
            .expect("フォルダが無い");
        let file = children
            .iter()
            .find(|c| c.name == "A.KIF")
            .expect("ファイルが無い");

        assert_eq!(file.size, Some(5));
        assert_eq!(file.extension.as_deref(), Some("kif"));
        assert!(
            file.last_modified.is_some_and(|t| t > 0),
            "{:?}",
            file.last_modified
        );
        assert_eq!(sub.size, None);
        assert_eq!(sub.extension, None);

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn two_symlinks_to_the_same_folder_both_appear() {
        let ws = temp_dir("twin-links");
        fs::create_dir_all(ws.join("real")).expect("作れない");
        if !symlink_dir(&ws.join("real"), &ws.join("l1"))
            || !symlink_dir(&ws.join("real"), &ws.join("l2"))
        {
            return;
        }

        let names: Vec<_> = walk_children(&ws).into_iter().map(|c| c.name).collect();
        assert_eq!(names, ["l1", "l2", "real"]);

        let _ = fs::remove_dir_all(&ws);
    }

    #[cfg(unix)]
    #[test]
    fn a_hidden_symlink_does_not_hide_a_later_one() {
        let ws = temp_dir("hidden-link");
        fs::create_dir_all(&ws).expect("作れない");
        fs::write(ws.join("a.kif"), "").expect("書けない");
        std::os::unix::fs::symlink(ws.join("a.kif"), ws.join("x")).expect("張れない");
        std::os::unix::fs::symlink(ws.join("a.kif"), ws.join("y.kif")).expect("張れない");

        let names: Vec<_> = walk_children(&ws).into_iter().map(|c| c.name).collect();
        assert_eq!(names, ["a.kif", "y.kif"]);

        let _ = fs::remove_dir_all(&ws);
    }

    #[cfg(unix)]
    #[test]
    fn an_unreadable_folder_does_not_take_the_tree_down() {
        use std::os::unix::fs::PermissionsExt;

        let ws = temp_dir("locked");
        fs::create_dir_all(ws.join("locked")).expect("作れない");
        fs::write(ws.join("a.kif"), "").expect("書けない");
        fs::set_permissions(ws.join("locked"), fs::Permissions::from_mode(0o000))
            .expect("変えられない");

        let names: Vec<_> = walk_children(&ws).into_iter().map(|c| c.name).collect();
        fs::set_permissions(ws.join("locked"), fs::Permissions::from_mode(0o755))
            .expect("戻せない");

        assert!(
            names.contains(&"a.kif".to_string()),
            "一覧ごと失った: {names:?}"
        );

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn walking_from_the_root_skips_a_link_to_itself() {
        let ws = temp_dir("walk-self");
        fs::create_dir_all(ws.join("2026")).expect("作れない");
        if !symlink_dir(&ws, &ws.join("self")) {
            return;
        }

        let tree = walk_from(&ws).expect("走査できない");
        let names: Vec<_> = tree
            .children
            .unwrap_or_default()
            .into_iter()
            .map(|c| c.name)
            .collect();
        assert_eq!(names, ["2026"]);

        let _ = fs::remove_dir_all(&ws);
    }
}
