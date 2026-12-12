//! 棋譜のヘッダをまとめて読むコマンド。棋譜検索が使う。

use serde::Deserialize;
use std::fs::{self, Metadata};
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::SystemTime;
use tauri::{command, AppHandle, Runtime};

use crate::workspace::guard::validate_under_root;
use crate::workspace::headers::{read_headers, stamp_of, HeaderRead};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{canonicalize_for_compare, is_kifu_file, is_under};

/// 1本のスレッドに渡す棋譜の数の下限。少ない数でスレッドを立てると、立てる手間のほうが読む手間より大きい
const MIN_PER_THREAD: usize = 64;

/// 読んでほしい棋譜1本。`stamp` は前に読んだときに返った stat の値で、初めてなら `None`
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HeaderRequest {
    path: String,
    stamp: Option<String>,
}

/// `requests` の棋譜のヘッダを読み、渡された順に返す。
///
/// **`root_dir` は設定値と突き合わせ、パスは1本ずつ `root_dir` の下かを見る。**
/// 設定を読む検査（`validate_under_root`）を1本ずつ呼ぶと、そのたびに設定ファイルを読む。
/// root の外のパスと、棋譜の拡張子でないパスは読まずに `Failed` で返す。
///
/// 送られた stat の値が今の stat の値（`stamp_of`）と同じ棋譜は、読まずに `Unchanged` で返す。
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
    requests: Vec<HeaderRequest>,
) -> Result<Vec<HeaderRead>, FsError> {
    let root_path = PathBuf::from(&root_dir);
    validate_under_root(&app, &root_path)?;
    let canonical_root = canonicalize_for_compare(&root_path)?;

    tauri::async_runtime::spawn_blocking(move || {
        read_all(&canonical_root, requests, SystemTime::now())
    })
    .await
    .map_err(|e| FsError::new(FsErrorCode::Unknown, e.to_string()))
}

fn read_all(
    canonical_root: &Path,
    requests: Vec<HeaderRequest>,
    now: SystemTime,
) -> Vec<HeaderRead> {
    let threads = thread::available_parallelism().map_or(1, |n| n.get());
    let per_thread = requests.len().div_ceil(threads).max(MIN_PER_THREAD);

    thread::scope(|scope| {
        let handles: Vec<_> = requests
            .chunks(per_thread)
            .map(|chunk| {
                let handle = scope.spawn(move || {
                    let mut inside = InsideRoot::new(canonical_root);
                    chunk
                        .iter()
                        .map(|r| read_one(&mut inside, r, now))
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
                        .map(|r| HeaderRead::Failed {
                            path: r.path.clone(),
                            error: FsError::new(FsErrorCode::Unknown, "reader thread panicked")
                                .with_path(r.path.clone()),
                        })
                        .collect()
                })
            })
            .collect()
    })
}

fn read_one(inside: &mut InsideRoot<'_>, request: &HeaderRequest, now: SystemTime) -> HeaderRead {
    let raw = &request.path;
    let path = PathBuf::from(raw);
    if !is_kifu_file(&path) {
        return HeaderRead::Failed {
            path: raw.to_owned(),
            error: FsError::new(FsErrorCode::InvalidExtension, "not a kifu file")
                .with_path(raw.to_owned()),
        };
    }
    let meta = match inside.metadata(&path) {
        Ok(meta) => meta,
        Err(error) => {
            return HeaderRead::Failed {
                path: raw.to_owned(),
                error,
            }
        }
    };
    let stamp = stamp_of(&meta, now);
    if stamp.is_some() && stamp == request.stamp {
        return HeaderRead::Unchanged {
            path: raw.to_owned(),
        };
    }
    read_headers(&path, stamp)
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
        let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(FsError::new(FsErrorCode::InvalidPath, "no parent")
                .with_path(path.to_string_lossy().to_string()));
        };
        // 末尾の `/` と `/.` を落としたパスで見る。残すと lstat が最後のリンクを辿り、リンクと分からない
        // （POSIX.1-2017 の 4.13 Pathname Resolution: 末尾に `/` のあるリンクは辿られる）
        let named = folder.join(name);
        let own = fs::symlink_metadata(&named).map_err(attach)?;
        let (canonical, meta) = if own.file_type().is_symlink() {
            (
                fs::canonicalize(&named).map_err(attach)?,
                fs::metadata(&named).map_err(attach)?,
            )
        } else {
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
            HeaderRead::Unchanged { path } | HeaderRead::Failed { path, .. } => {
                (path.as_str(), false)
            }
        }
    }

    /// stat の値を持たない、初めての読み込みの要求
    fn first_time(paths: &[String]) -> Vec<HeaderRequest> {
        paths
            .iter()
            .map(|p| HeaderRequest {
                path: p.clone(),
                stamp: None,
            })
            .collect()
    }

    fn read_paths(canonical_root: &Path, paths: Vec<String>) -> Vec<HeaderRead> {
        read_all(canonical_root, first_time(&paths), SystemTime::now())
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
        let reads = read_paths(&canonical, paths.clone());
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
            let request = &first_time(&[p.to_string_lossy().to_string()])[0];
            match read_one(&mut InsideRoot::new(&canonical), request, SystemTime::now()) {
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
        let reads = read_paths(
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
        let reads = read_paths(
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

    /// 更新時刻を、stat の値を返さない時間より前へ戻す
    fn age(path: &Path) {
        let past = SystemTime::now() - std::time::Duration::from_secs(60);
        fs::File::options()
            .write(true)
            .open(path)
            .and_then(|f| f.set_modified(past))
            .expect("更新時刻を戻せる");
    }

    /// inode の変更時刻（秒とナノ秒）
    #[cfg(unix)]
    fn changed_at(path: &Path) -> (i64, i64) {
        use std::os::unix::fs::MetadataExt;
        let meta = fs::metadata(path).expect("在る");
        (meta.ctime(), meta.ctime_nsec())
    }

    fn stamp_in(read: &HeaderRead) -> Option<String> {
        match read {
            HeaderRead::Read { stamp, .. } => stamp.clone(),
            other => panic!("読めるはず: {other:?}"),
        }
    }

    /// 書いたばかりの棋譜にも stat の値が返る時刻。`RACY_WINDOW` より先へ進めた今
    fn later() -> SystemTime {
        SystemTime::now() + crate::workspace::headers::RACY_WINDOW * 2
    }

    fn again(path: &Path, stamp: Option<String>) -> HeaderRequest {
        HeaderRequest {
            path: path.to_string_lossy().to_string(),
            stamp,
        }
    }

    /// 前に返った stat の値を送り返すと、変わっていない棋譜は読まずに `Unchanged` で返る
    #[test]
    fn an_unchanged_file_is_not_read_again() {
        let root = temp_dir("headers-unchanged");
        let path = root.join("a.kif");
        fs::write(&path, "先手：甲\n").expect("書ける");
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let first = read_all(&canonical, vec![again(&path, None)], later());
        let stamp = stamp_in(&first[0]);
        assert!(stamp.is_some(), "stat の値が返っていない: {first:?}");

        let second = read_all(&canonical, vec![again(&path, stamp)], later());
        assert!(
            matches!(second[0], HeaderRead::Unchanged { .. }),
            "{second:?}"
        );
    }

    /// 書き換えた棋譜は読み直す。バイト数を変えず、更新時刻を戻しても読み直す（Unix は inode の変更時刻を見る）
    #[cfg(unix)]
    #[test]
    fn a_rewritten_file_is_read_again_even_with_the_same_size_and_time() {
        let root = temp_dir("headers-rewritten");
        let path = root.join("a.kif");
        fs::write(&path, "先手：甲\n").expect("書ける");
        age(&path);
        let modified = fs::metadata(&path)
            .and_then(|m| m.modified())
            .expect("在る");
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let first = read_all(&canonical, vec![again(&path, None)], later());
        let stamp = stamp_in(&first[0]);
        let changed_before = changed_at(&path);

        // Linux は変更時刻を粗い時計（数ミリ秒刻み）で付けるので、待たずに書き換えると前と同じ値になりうる。
        // 本番は変更時刻が `RACY_WINDOW` より古い棋譜にしか stat の値を返さないので、この重なりは起きない。
        // `later()` でその待ちを飛ばしているぶん、変更時刻が進むまで書き換え直す
        loop {
            fs::write(&path, "先手：乙\n").expect("書ける");
            fs::File::options()
                .write(true)
                .open(&path)
                .and_then(|f| f.set_modified(modified))
                .expect("更新時刻を戻せる");
            if changed_at(&path) != changed_before {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(1));
        }

        let second = read_all(&canonical, vec![again(&path, stamp)], later());
        match &second[0] {
            HeaderRead::Read { fields, .. } => {
                assert_eq!(fields, &[("先手".to_owned(), "乙".to_owned())])
            }
            other => panic!("読み直すはず: {other:?}"),
        }
    }

    /// 更新されたばかりの棋譜には stat の値を返さない。同じ時刻のまま続けて書き換えられても、次に読み直す
    #[test]
    fn a_just_written_file_gets_no_stamp() {
        let root = temp_dir("headers-racy");
        let path = root.join("a.kif");
        fs::write(&path, "先手：甲\n").expect("書ける");
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let first = read_paths(&canonical, vec![path.to_string_lossy().to_string()]);
        assert_eq!(stamp_in(&first[0]), None);
    }

    /// 更新時刻が古くても、inode の変更時刻が新しい棋譜には stat の値を返さない。
    /// 変更時刻が1秒刻みのファイルシステムで、同じ秒の中の書き換えを見落とさないため
    #[cfg(unix)]
    #[test]
    fn a_file_changed_just_now_gets_no_stamp_even_with_an_old_modified_time() {
        let root = temp_dir("headers-racy-ctime");
        let path = root.join("a.kif");
        fs::write(&path, "先手：甲\n").expect("書ける");
        age(&path);
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let first = read_paths(&canonical, vec![path.to_string_lossy().to_string()]);
        assert_eq!(stamp_in(&first[0]), None);
    }

    /// 末尾に `/` か `/.` を付けても、root の外のフォルダを指すリンクを中と判定しない
    #[test]
    fn a_trailing_slash_does_not_hide_a_link_that_points_outside() {
        let root = temp_dir("headers-trailing");
        let outside = temp_dir("headers-trailing-outside");
        if !symlink(&outside, &root.join("リンク.kif"), true) {
            eprintln!("symlink を作れないので飛ばす");
            return;
        }
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let link = root.join("リンク.kif").to_string_lossy().to_string();
        let reads = read_paths(&canonical, vec![format!("{link}/"), format!("{link}/.")]);
        let refused = Some(std::mem::discriminant(&FsErrorCode::InvalidPath));
        assert_eq!(
            reads.iter().map(code_of).collect::<Vec<_>>(),
            [refused, refused],
            "{reads:?}"
        );
    }

    /// stat の値が合っても、root の外の棋譜は `Unchanged` にせず断る
    #[test]
    fn a_stamp_does_not_let_a_path_outside_the_root_through() {
        let root = temp_dir("headers-stamp-root");
        let outside = temp_dir("headers-stamp-outside").join("外.kif");
        fs::write(&outside, "先手：外\n").expect("書ける");
        let meta = fs::metadata(&outside).expect("在る");
        let now = later();
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let reads = read_all(&canonical, vec![again(&outside, stamp_of(&meta, now))], now);
        assert_eq!(
            code_of(&reads[0]),
            Some(std::mem::discriminant(&FsErrorCode::InvalidPath))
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
        let reads = read_paths(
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
