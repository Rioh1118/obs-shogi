//! 棋譜のヘッダをまとめて読むコマンド。棋譜検索が使う。

use std::path::PathBuf;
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

fn read_all(canonical_root: &std::path::Path, paths: Vec<String>) -> Vec<HeaderRead> {
    let threads = thread::available_parallelism().map_or(1, |n| n.get());
    let per_thread = paths.len().div_ceil(threads).max(MIN_PER_THREAD);

    thread::scope(|scope| {
        let handles: Vec<_> = paths
            .chunks(per_thread)
            .map(|chunk| {
                let handle = scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|p| read_one(canonical_root, p))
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

fn read_one(canonical_root: &std::path::Path, raw: &str) -> HeaderRead {
    let path = PathBuf::from(raw);
    let refuse = |code: FsErrorCode, message: &str| HeaderRead::Failed {
        path: raw.to_owned(),
        error: FsError::new(code, message).with_path(raw.to_owned()),
    };
    if !is_kifu_file(&path) {
        return refuse(FsErrorCode::InvalidExtension, "not a kifu file");
    }
    match canonicalize_for_compare(&path) {
        Ok(canonical) if is_under(canonical_root, &canonical) => read_headers(&path),
        Ok(_) => refuse(FsErrorCode::InvalidPath, "path is outside project root"),
        Err(error) => HeaderRead::Failed {
            path: raw.to_owned(),
            error,
        },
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
            match read_one(&canonical, &p.to_string_lossy()) {
                HeaderRead::Failed { error, .. } => {
                    assert!(std::mem::discriminant(&error.code) == std::mem::discriminant(&code))
                }
                other => panic!("読まずに断るはず: {other:?}"),
            }
        }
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
