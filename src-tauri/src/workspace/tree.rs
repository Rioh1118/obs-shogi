//! ワークスペースを歩いて、画面に出すツリーを組む。

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use ::fs::error::FsError;
use ::fs::path::{is_kifu_file, is_os_bookkeeping, is_under, lowercase_extension, plain_spelling};

use super::types::FileTreeNode;

/// 降りてよい深さの上限。再帰のフレーム数を止める。
///
/// `followed` は同じ実体を2度辿らないだけなので、相異なるディレクトリをチェーン状に
/// symlink で繋ぐと深さがディレクトリ数まで伸びる。走査は再帰なので、
/// 深いほどスタックが積み上がる。Rust のスタックオーバーフローはパニックとして
/// 捕まえられず、`get_file_tree` は `Err` すら返せないまま落ちる。
///
/// 実体のディレクトリだけでこの深さに達する棋譜庫は無い
const MAX_DEPTH: usize = 64;

/// 作ってよいノード数の上限。総数を止める。
///
/// 深さの上限では足りない。`ws/a0..a7` の中で互いを指す symlink を張ると、
/// 経路が順列に展開されて**深さ8のまま175万ノード**になる。深さの上限は
/// 一度も効かない。1ノードごとに識別子とフルパスの String を持つので、
/// 数百 MB の割り当てと直列化になり、`get_file_tree` の応答が返らない。
///
/// ファイルも数える。ディレクトリの下降だけを止めると、1つのフォルダに
/// 数十万の `.csa` を置いた形（floodgate の取り込み）で上限が効かない。
///
/// 20万は、想定する最大の棋譜庫（年/月/日で切って数万局）の1桁上に置いた値。
/// 実測で足りなくなったら、`find <root> | wc -l` の結果を根拠として上げる
const MAX_NODES: usize = 200_000;

/// 走査の途中の状態。
///
/// `followed` は、root と、いまの経路で辿った symlink の解決先を積む。
/// root の中で閉じた symlink は一覧に出す（`ws/current -> ws/2026/08` は普通の
/// 使い方）ので、これが無いと自分や祖先を指す1本で同じ部分木を積み直す。
/// 深さは `MAX_DEPTH` が止めるが、そこまでの部分木が毎回複製される。
///
/// root を最初に入れておく。入れないと `ws/self -> .` が1階層降りてから
/// 初めて弾かれる。
///
/// **経路ごとに持ち、`&mut` で回す。** 訪問済みの集合にすると、同じ実体を指す
/// 2本の symlink のうち後の1本が黙って消える。複製にすると項目ごとに Vec を作る
struct Walk<'a> {
    canonical_root: &'a Path,
    followed: Vec<PathBuf>,
    depth: usize,
    /// あと何ノード作ってよいか。走査全体で1つを分け合う。
    ///
    /// 0 になったところで、そのディレクトリを `truncated` にして以降の項目を積まない。
    /// サブツリーごとに持たせると、サブツリーの数だけ上限が掛け算になって上限にならない
    budget: usize,
    /// 次に振る行の識別子。走査の中で一意なら足り、乱数は要らない（画面は走査をまたいで比べない）
    next_id: usize,
}

/// `path` の1行を作り、フォルダなら下の行を積む。
///
/// 下の行が読めなくても、その行を落として残りを返す。
/// `Err` を返すのは `path` 自身の属性か、フォルダの一覧を読めないとき。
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

    // **深さの上限を見るのはここだけ。** 下のループはノード数しか見ないので、
    // この条件を外すと `MAX_DEPTH` が完全に消える（結果はスタックオーバーフローで、
    // パニックとして捕まえられずプロセスごと落ちる）
    if is_dir && walk.depth >= MAX_DEPTH {
        node.truncated = true;
    } else if is_dir {
        let mut children = Vec::new();

        // **降りる前に並べる。** `read_dir` の順は OS まかせ（APFS はハッシュ順）なので、
        // 並べずに打ち切ると、同じディレクトリでも読み直すたびに消える行が入れ替わる。
        // キーは `OsString` を新しく確保するので `sort_by_cached_key`
        // （`sort_by_key` はキー関数を比較のたびに呼ぶ）
        let mut entries: Vec<_> = fs::read_dir(path)
            .map_err(FsError::from)?
            .filter_map(Result::ok)
            .collect();
        entries.sort_by_cached_key(|entry| {
            let name = entry.file_name();
            (name.to_str().is_none(), name)
        });
        let mut shown_names = HashSet::new();

        // 予算が尽きていても `read_dir` は済んでいる。**空のディレクトリで
        // 「以降は出ません」と出さない**ために、1つでも隠したときだけフラグを立てる。
        // ここを入口の条件（`budget == 0` で降りない）にすると、予算が
        // ちょうど尽きた瞬間に降りた空のフォルダにもフラグが立つ
        for entry in entries {
            let child_path = entry.path();

            // **root の外へ出る symlink は落とす。** `Path::is_dir` は symlink を辿るので、
            // 素通しにすると一覧がホーム以下まで広がる。しかも辿った先は `read_file` の
            // 検査が canonicalize して弾くので、見えるのに開けない行になる。
            //
            // root の中で閉じている symlink（`ws/current -> ws/2026/08`）は普通の使い方で、
            // 中身も開けるので残す。無条件に落とすと、何も伝えないまま一覧から消える。
            // 落とした行があることは利用者に出ない。読めないフォルダを落とすのと同じで、
            // `docs/spec/screens/file-tree.md` はそちらを「いま満たしていないこと」に載せている
            // OS の帳簿（`._a.kif`、ごみ箱）は出さない。予算にも打ち切りにも数えない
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
                // 自分か祖先を指す symlink。降りると同じ部分木を積み直す
                if walk.followed.contains(&resolved) {
                    continue;
                }
                walk.followed.push(resolved);
                pushed = true;
            }

            // symlink でなければ、種別は一覧を読んだ時点で分かっている。`Path::is_dir` で
            // 聞き直すと、1項目ごとに stat が1回増える（下の再帰でもう1回読む）
            let is_dir = if file_type.is_symlink() {
                child_path.is_dir()
            } else {
                file_type.is_dir()
            };
            if !is_dir && !is_kifu_file(&child_path) {
                // 一覧に出さない項目（`.DS_Store` など）。予算にも打ち切りにも数えない。
                // 数えると、隠した行が1つも無いのに「以降は出ません」と出る
                if pushed {
                    walk.followed.pop();
                }
                continue;
            }

            // 画面は `path` で行を見分けるので、`to_string_lossy` で同じ文字列になる名前は1行だけ出す。
            // UTF-8 でない名前は置き換え文字に化け、別の名前と重なる。UTF-8 の名前を先に並べてあるので、
            // そのまま開ける名前の方が残る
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
                // 1項目を読めなくても一覧全体は返す。返さないと、
                // 権限の無いフォルダが1つあるだけでツリーが出なくなる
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

/// 渡されたディレクトリをルートとしてツリーを組む。
///
/// **root の外へ出ないことはここが受け持つ。** 呼び出し側の検査は引数1点しか
/// 見ないので、走査の途中で symlink が外へ出るかどうかは見られない。
pub fn walk_from(root_path: &Path) -> Result<FileTreeNode, FsError> {
    // symlink まで解決しておく。解決前のパスを `canonical_root` にすると、
    // 配下かどうかの判定が解決後のパスと噛み合わない
    let canonical_path = root_path.canonicalize().map_err(FsError::from)?;
    let mut walk = Walk {
        // **引数のディレクトリ**であって、設定上の root ではない。
        // 部分木を渡す呼び方（いまは無い）を足すと、その外を指す symlink が落ちる
        canonical_root: &canonical_path,
        followed: vec![canonical_path.clone()],
        depth: 0,
        budget: MAX_NODES,
        next_id: 0,
    };
    // 歩くのは `plain_spelling` の綴りから。ノードの `path` は webview へ渡る。
    // `canonical_root` と `followed` は `fs::canonicalize` の結果と比べるので解決後のまま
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

    /// ディレクトリへの symlink。**張れたかを返す。**
    ///
    /// Windows は開発者モードか権限が要る。ここで `return` しても呼び出し側の
    /// テストは続くので、飛ばす判断は呼び出し側でしかできない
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

    /// `ws/self -> .` は自分を指すので降りない。降りると同じ部分木を
    /// 積み直し、深さの上限まで複製が増える
    #[test]
    fn a_symlink_pointing_at_itself_does_not_recurse_forever() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-tree-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("2026/08")).expect("作れない");

        if !symlink_dir(&tmp, &tmp.join("self")) {
            return; // symlink を張れない環境（Windows の既定）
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

        // `self` は自分を指すので降りない。`2026` は普通のディレクトリなので残る
        assert!(children.iter().any(|c| c.name == "2026"));
        assert!(
            children.iter().all(|c| c.name != "self"),
            "自分を指す symlink を降りている"
        );

        let _ = fs::remove_dir_all(&tmp);
    }

    /// root の外へ出る symlink は落とす。一覧がホーム以下まで広がるのを止める
    /// 唯一の場所なので、無効化する変異で必ず落ちる形にしておく
    #[test]
    fn drops_a_symlink_that_escapes_the_root() {
        let base = temp_dir("escape");
        let ws = base.join("ws");
        fs::create_dir_all(ws.join("2026")).expect("作れない");
        fs::create_dir_all(base.join("outside/secret")).expect("作れない");
        if !symlink_dir(&base.join("outside"), &ws.join("escape")) {
            return; // symlink を張れない環境（Windows の既定）
        }

        let children = walk_children(&ws);

        assert!(children.iter().any(|c| c.name == "2026"));
        assert!(
            children.iter().all(|c| c.name != "escape"),
            "root の外へ出る symlink を残している"
        );

        let _ = fs::remove_dir_all(&base);
    }

    /// 互いを指し合う symlink の組。循環はしないが、経路が順列に展開されて
    /// ノード数が指数的に増える。深さは浅いままなので `MAX_DEPTH` は効かない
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
                    return; // symlink を張れない環境（Windows の既定）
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

        // 予算 + 自分。**余裕を持たせない。** `<= 600` のように緩めると、
        // 予算の減らし忘れが100ノードぶん見逃される
        assert!(count_nodes(&node) <= 501, "ノード数が抑えられていない");

        let _ = fs::remove_dir_all(&base);
    }

    /// 予算はファイルも数える。数えないと、1つのフォルダに数十万の棋譜を置いた形
    /// （floodgate の取り込み）で上限が効かない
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

    /// 予算がちょうど尽きた瞬間に降りたフォルダに、隠した行が1つも無いのに
    /// 「以降は出ません」と出さない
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
            // `empty` へ降りるぶんだけ。降りた先では 0 になっている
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

    /// 打ち切る位置が読み直しのたびに変わらない。`read_dir` の順は OS まかせ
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

    /// ツリーと局面検索は、同じ棋譜を同じ綴りで名乗り、その綴りは `\\?\` で始まらない。
    ///
    /// 検索のヒットはパスの文字列でツリーのノードを引き、開いている棋譜が root の内側かは
    /// `isSameOrDescendantPath` が文字列で見る。Windows で `\\?\` が残ると、
    /// `C:\kifu` の中の棋譜が「外にある」と判定され、開いた直後に閉じられる。
    ///
    /// **`\\?\` が付くのは Windows だけなので、他の OS では意味を持たない。**
    /// CI の `Tests on Windows` がこのテストを名指しで走らせる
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
        // 設定のルートもこの形で読む（`settings::app`）。違うと棋譜が全部ルートの外になる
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

    /// OS の帳簿（macOS の付随ファイル、ごみ箱）は、ツリーにも局面検索の走査にも出ない。
    /// 利用者がドットで始めたフォルダは残す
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

    /// root の中で閉じた symlink は普通の使い方なので残す
    #[test]
    fn keeps_a_symlink_that_stays_inside_the_root() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-tree-in-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("2026/08")).expect("作れない");

        if !symlink_dir(&tmp.join("2026/08"), &tmp.join("current")) {
            return; // symlink を張れない環境（Windows の既定）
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

    /// 深さの上限に着いたフォルダは、降りずに打ち切りのフラグを立てる。
    /// 1階層降りるごとに深さを数えるので、上限の1階層手前から降りた子で止まる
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

    /// フォルダを先に、同じ種類の中は名前の順に並べる。中身の無いフォルダは子を持たない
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

    /// 1回の走査の中で、行の識別子は重ならない。画面は識別子で改名中の行を見分ける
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

    /// ファイルの行は大きさと小文字の拡張子と更新時刻を持つ。フォルダの行は、名前に `.` があっても大きさと拡張子を持たない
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

    /// 同じフォルダを指す2本の symlink は、どちらも一覧に出る。
    /// 辿った解決先は経路を戻るときに外すので、兄弟の行には効かない
    #[test]
    fn two_symlinks_to_the_same_folder_both_appear() {
        let ws = temp_dir("twin-links");
        fs::create_dir_all(ws.join("real")).expect("作れない");
        if !symlink_dir(&ws.join("real"), &ws.join("l1"))
            || !symlink_dir(&ws.join("real"), &ws.join("l2"))
        {
            return; // symlink を張れない環境（Windows の既定）
        }

        let names: Vec<_> = walk_children(&ws).into_iter().map(|c| c.name).collect();
        assert_eq!(names, ["l1", "l2", "real"]);

        let _ = fs::remove_dir_all(&ws);
    }

    /// 一覧に出さない symlink の解決先は、後に続く行の判定に残らない。
    ///
    /// `x -> a.kif` は名前が棋譜でないので出さない。その解決先を外し忘れると、
    /// 同じ棋譜を指す `y.kif` が「辿った先」と見なされて消える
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

    /// 読めないフォルダが1つあっても、残りの一覧は返す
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

    /// `walk_from` は root を辿った先に数えてから歩くので、自分を指す symlink を1階層も降りない
    #[test]
    fn walking_from_the_root_skips_a_link_to_itself() {
        let ws = temp_dir("walk-self");
        fs::create_dir_all(ws.join("2026")).expect("作れない");
        if !symlink_dir(&ws, &ws.join("self")) {
            return; // symlink を張れない環境（Windows の既定）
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
