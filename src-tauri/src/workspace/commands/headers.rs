//! 棋譜の情報をまとめて読み取る Tauri コマンド。並列の読み取りと、棋譜ごとのパスの検査を隠蔽する。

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

const MIN_PER_THREAD: usize = 64;

/// 棋譜の情報を読み取る、1つの棋譜の指定。`stamp` は、前回の [`HeaderRead::Read`] の `stamp` である。
#[derive(Deserialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct HeaderRequest {
    path: String,
    stamp: Option<String>,
}

/// `requests` の棋譜の情報を読み取って、`requests` と同じ順序と同じ件数で返す。
///
/// `stamp` が現在のファイルの値と一致する棋譜は、読み取らないで [`HeaderRead::Unchanged`] を返す。
/// 読み取れない棋譜、`root_dir` の外の棋譜、棋譜の拡張子ではないファイルは、
/// 全体のエラーにしないで [`HeaderRead::Failed`] を返す。
///
/// # エラー
///
/// `root_dir` が `validate_under_root` の検査に合格しない場合と、読み取りの処理が異常終了した場合に返す。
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

    fn metadata(&mut self, path: &Path) -> Result<Metadata, FsError> {
        let attach = |e: io::Error| FsError::from(e).with_path(path.to_string_lossy().to_string());
        let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(FsError::new(FsErrorCode::InvalidPath, "no parent")
                .with_path(path.to_string_lossy().to_string()));
        };
        // 最後の項目がシンボリックリンクで、末尾に `/` があるパスは、リンク先に解決される
        // （POSIX.1-2017 の「4.13 Pathname Resolution」）。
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

    fn age(path: &Path) {
        let past = SystemTime::now() - std::time::Duration::from_secs(60);
        fs::File::options()
            .write(true)
            .open(path)
            .and_then(|f| f.set_modified(past))
            .expect("更新時刻を戻せる");
    }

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

    fn later() -> SystemTime {
        SystemTime::now() + crate::workspace::headers::RACY_WINDOW * 2
    }

    fn again(path: &Path, stamp: Option<String>) -> HeaderRequest {
        HeaderRequest {
            path: path.to_string_lossy().to_string(),
            stamp,
        }
    }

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

    #[test]
    fn a_just_written_file_gets_no_stamp() {
        let root = temp_dir("headers-racy");
        let path = root.join("a.kif");
        fs::write(&path, "先手：甲\n").expect("書ける");
        let canonical = canonicalize_for_compare(&root).expect("在る");
        let first = read_paths(&canonical, vec![path.to_string_lossy().to_string()]);
        assert_eq!(stamp_in(&first[0]), None);
    }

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
