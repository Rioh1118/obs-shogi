//! 棋譜のヘッダをまとめて読むコマンド。棋譜検索が使う。

use std::fs::{self, Metadata};
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use tauri::{command, AppHandle, Runtime};

use crate::workspace::guard::validate_under_root;
use crate::workspace::headers::{read_headers, HeaderRead};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{canonicalize_for_compare, is_kifu_file, is_under};

/// 1本のスレッドに渡す棋譜の数の下限。少ない数でスレッドを立てると、立てる手間のほうが読む手間より大きい
const MIN_PER_THREAD: usize = 64;

/// `paths` の棋譜のヘッダを読み、渡された順に返す。
///
/// **`root_dir` は設定値と突き合わせ、`paths` は1本ずつ `root_dir` の下かを見る。**
/// 設定を読む検査（`validate_under_root`）を1本ずつ呼ぶと、そのたびに設定ファイルを読む。
/// root の外のパスと、棋譜の拡張子でないパスは読まずに `Failed` で返す。
///
/// パスは webview のツリーから渡す。ここで歩き直すと、ツリーに出る棋譜と棋譜検索が引く棋譜が
/// 別の走査の結果になり、片方にだけある棋譜ができる。
///
/// 読むのは `spawn_blocking` の中で、スレッドに分けて並べて読む。理由は `get_file_tree` と同じで、
/// 同期のコマンドはメインスレッドで走り、読む間ウィンドウが止まる。
#[command]
pub async fn read_kifu_headers<R: Runtime>(
    app: AppHandle<R>,
    root_dir: String,
    paths: Vec<String>,
) -> Result<Vec<HeaderRead>, FsError> {
    let root_path = PathBuf::from(&root_dir);
    validate_under_root(&app, &root_path)?;
    let canonical_root = canonicalize_for_compare(&root_path)?;

    tauri::async_runtime::spawn_blocking(move || read_all(&canonical_root, paths))
        .await
        .map_err(|e| FsError::new(FsErrorCode::Unknown, e.to_string()))
}

fn read_all(canonical_root: &Path, paths: Vec<String>) -> Vec<HeaderRead> {
    let threads = thread::available_parallelism().map_or(1, |n| n.get());
    let per_thread = paths.len().div_ceil(threads).max(MIN_PER_THREAD);

    thread::scope(|scope| {
        let handles: Vec<_> = paths
            .chunks(per_thread)
            .map(|chunk| {
                let handle = scope.spawn(move || {
                    let mut inside = InsideRoot::new(canonical_root);
                    chunk
                        .iter()
                        .map(|p| read_one(&mut inside, p))
                        .collect::<Vec<_>>()
                });
                (chunk, handle)
            })
            .collect();
        handles
            .into_iter()
            .flat_map(|(chunk, handle)| {
                // スレッドが panic したら、受け持った棋譜を1本ずつ失敗として返す。落とすと
                // 「渡した数だけ返る」が崩れ、読めなかった棋譜が数にも出ない
                handle.join().unwrap_or_else(|_| {
                    chunk
                        .iter()
                        .map(|p| HeaderRead::Failed {
                            path: p.clone(),
                            error: FsError::new(FsErrorCode::Unknown, "reader thread panicked")
                                .with_path(p.clone()),
                        })
                        .collect()
                })
            })
            .collect()
    })
}

fn read_one(inside: &mut InsideRoot<'_>, raw: &str) -> HeaderRead {
    let path = PathBuf::from(raw);
    if !is_kifu_file(&path) {
        return HeaderRead::Failed {
            path: raw.to_owned(),
            error: FsError::new(FsErrorCode::InvalidExtension, "not a kifu file")
                .with_path(raw.to_owned()),
        };
    }
    match inside.metadata(&path) {
        Ok(_) => read_headers(&path),
        Err(error) => HeaderRead::Failed {
            path: raw.to_owned(),
            error,
        },
    }
}

/// root の外を読まないための検査。棋譜ごとに `fs::canonicalize` を呼ばず、フォルダの解決を使い回す。
///
/// 棋譜そのものがリンクでなければ、解決した先は「解決したフォルダ + 名前」と同じになる。
/// リンクの棋譜だけを丸ごと解決する。続けて同じフォルダの棋譜が来るので、覚えるのは直前のフォルダだけ。
struct InsideRoot<'a> {
    canonical_root: &'a Path,
    last_folder: Option<(PathBuf, PathBuf)>,
}

impl<'a> InsideRoot<'a> {
    fn new(canonical_root: &'a Path) -> Self {
        Self {
            canonical_root,
            last_folder: None,
        }
    }

    /// `path` が root の中にあれば、その棋譜の stat（リンクなら指す先の stat）を返す
    fn metadata(&mut self, path: &Path) -> Result<Metadata, FsError> {
        let attach = |e: io::Error| FsError::from(e).with_path(path.to_string_lossy().to_string());
        let own = fs::symlink_metadata(path).map_err(attach)?;
        let (canonical, meta) = if own.file_type().is_symlink() {
            (
                fs::canonicalize(path).map_err(attach)?,
                fs::metadata(path).map_err(attach)?,
            )
        } else {
            let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
                return Err(FsError::new(FsErrorCode::InvalidPath, "no parent")
                    .with_path(path.to_string_lossy().to_string()));
            };
            (
                self.canonical_folder(folder).map_err(attach)?.join(name),
                own,
            )
        };
        if !is_under(self.canonical_root, &canonical) {
            return Err(
                FsError::new(FsErrorCode::InvalidPath, "path is outside project root")
                    .with_path(path.to_string_lossy().to_string()),
            );
        }
        Ok(meta)
    }

    fn canonical_folder(&mut self, folder: &Path) -> io::Result<PathBuf> {
        if let Some((raw, canonical)) = &self.last_folder {
            if raw == folder {
                return Ok(canonical.clone());
            }
        }
        let canonical = fs::canonicalize(folder)?;
        self.last_folder = Some((folder.to_path_buf(), canonical.clone()));
        Ok(canonical)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use test_support::dir::temp_dir;

    fn status(read: &HeaderRead) -> (&str, bool) {
        match read {
            HeaderRead::Read { path, .. } => (path.as_str(), true),
            HeaderRead::Failed { path, .. } => (path.as_str(), false),
        }
    }

    /// 渡した順に、渡した数だけ返る。スレッドに分けても順は崩れない
    #[test]
    fn returns_one_result_per_path_in_the_given_order() {
        let root = temp_dir("headers-order");
        let paths: Vec<String> = (0..200)
            .map(|i| {
                let p = root.join(format!("{i:03}.kif"));
                fs::write(&p, format!("先手：{i}\n手数--\n")).expect("書ける");
                p.to_string_lossy().to_string()
            })
            .collect();
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let reads = read_all(&canonical, paths.clone());
        let got: Vec<_> = reads.iter().map(|r| status(r).0.to_owned()).collect();
        assert_eq!(got, paths);
        assert!(reads.iter().all(|r| status(r).1));
    }

    #[test]
    fn refuses_paths_outside_the_root_and_non_kifu_files_without_reading() {
        let root = temp_dir("headers-root");
        let outside = temp_dir("headers-outside").join("外.kif");
        fs::write(&outside, "先手：外\n").expect("書ける");
        let text = root.join("メモ.txt");
        fs::write(&text, "先手：メモ\n").expect("書ける");
        let canonical = canonicalize_for_compare(&root).expect("在る");

        for (p, code) in [
            (outside, FsErrorCode::InvalidPath),
            (text, FsErrorCode::InvalidExtension),
        ] {
            match read_one(&mut InsideRoot::new(&canonical), &p.to_string_lossy()) {
                HeaderRead::Failed { error, .. } => {
                    assert!(std::mem::discriminant(&error.code) == std::mem::discriminant(&code))
                }
                other => panic!("読まずに断るはず: {other:?}"),
            }
        }
    }

    /// symlink を作る。**作れたかを返す。** Windows は開発者モードか権限が要る
    #[must_use]
    fn symlink(target: &std::path::Path, link: &std::path::Path, dir: bool) -> bool {
        #[cfg(unix)]
        {
            let _ = dir;
            std::os::unix::fs::symlink(target, link).expect("作れない");
            true
        }
        #[cfg(windows)]
        {
            if dir {
                std::os::windows::fs::symlink_dir(target, link).is_ok()
            } else {
                std::os::windows::fs::symlink_file(target, link).is_ok()
            }
        }
    }

    fn code_of(read: &HeaderRead) -> Option<std::mem::Discriminant<FsErrorCode>> {
        match read {
            HeaderRead::Failed { error, .. } => Some(std::mem::discriminant(&error.code)),
            _ => None,
        }
    }

    /// root の中に置いたリンクでも、指す先が root の外なら読まない。棋譜へのリンクも、フォルダへのリンクも
    #[test]
    fn refuses_a_link_inside_the_root_that_points_outside() {
        let root = temp_dir("headers-link-escape");
        let outside = temp_dir("headers-link-outside");
        fs::write(outside.join("外.kif"), "先手：外\n").expect("書ける");
        if !symlink(&outside.join("外.kif"), &root.join("リンク.kif"), false)
            || !symlink(&outside, &root.join("外のフォルダ"), true)
        {
            eprintln!("symlink を作れないので飛ばす");
            return;
        }
        fs::write(root.join("内.kif"), "先手：内\n").expect("書ける");
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let inside = root.join("内.kif").to_string_lossy().to_string();
        // root の中の棋譜を間に挟む。フォルダの解決を使い回しても、別のフォルダの判定を持ち越さない
        let reads = read_all(
            &canonical,
            vec![
                inside.clone(),
                root.join("リンク.kif").to_string_lossy().to_string(),
                root.join("外のフォルダ")
                    .join("外.kif")
                    .to_string_lossy()
                    .to_string(),
                inside,
            ],
        );
        let refused = Some(std::mem::discriminant(&FsErrorCode::InvalidPath));
        assert_eq!(
            reads.iter().map(code_of).collect::<Vec<_>>(),
            [None, refused, refused, None],
            "root の外を指すリンクを読んだ: {reads:?}"
        );
    }

    /// root の中で閉じたリンクは読む。棋譜へのリンクも、フォルダへのリンクも
    #[test]
    fn reads_a_link_that_stays_inside_the_root() {
        let root = temp_dir("headers-link-inside");
        fs::create_dir_all(root.join("本体")).expect("作れる");
        fs::write(root.join("本体").join("a.kif"), "先手：甲\n").expect("書ける");
        if !symlink(
            &root.join("本体").join("a.kif"),
            &root.join("リンク.kif"),
            false,
        ) || !symlink(&root.join("本体"), &root.join("近道"), true)
        {
            eprintln!("symlink を作れないので飛ばす");
            return;
        }
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let reads = read_all(
            &canonical,
            vec![
                root.join("リンク.kif").to_string_lossy().to_string(),
                root.join("近道")
                    .join("a.kif")
                    .to_string_lossy()
                    .to_string(),
            ],
        );
        assert!(
            reads.iter().all(|r| status(r).1),
            "root の中で閉じたリンクを断った: {reads:?}"
        );
    }

    /// 消えた棋譜は1件の失敗。全体を失敗にすると、ツリーを読んだ後に1本消えただけで棋譜検索が欄を引けなくなる
    #[test]
    fn a_vanished_file_is_one_failure_not_the_whole_call() {
        let root = temp_dir("headers-vanished");
        let kept = root.join("在る.kif");
        fs::write(&kept, "先手：甲\n").expect("書ける");
        let gone = root.join("消えた.kif");
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let reads = read_all(
            &canonical,
            vec![
                kept.to_string_lossy().to_string(),
                gone.to_string_lossy().to_string(),
            ],
        );
        assert_eq!(
            reads.iter().map(|r| status(r).1).collect::<Vec<_>>(),
            [true, false]
        );
    }
}
