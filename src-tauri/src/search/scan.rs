//! ワークスペースにある棋譜のファイルを列挙する処理。
//!
//! ファイルの内容は読み取らない。変更の有無は、大きさと更新時刻だけで判定する。
//! 棋譜の読み取りの方法を変更した場合は、`CACHE_VERSION` を増やさないと、変更していない棋譜が読み取り直されない。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use ::fs::path::{is_os_bookkeeping, plain_spelling};
use thiserror::Error;
use walkdir::{DirEntry, WalkDir};

use crate::kifu::format::KifuFormat;

/// 走査しないフォルダの名前。大文字と小文字を区別する。
const IGNORED_DIRS: [&str; 3] = [".git", "node_modules", "target"];

/// ワークスペースの全体を走査できない理由。英語の内部の文なので、画面に表示しない。
///
/// 一部の場所を読み取れない場合は、エラーではなく `Scan` の値で示す。
#[derive(Debug, Error)]
pub enum ScanError {
    #[error("root directory does not exist: {0}")]
    RootNotFound(String),

    /// フォルダは存在するが、読み取れない（権限がない場合など）
    #[error("root directory is not readable: {0}")]
    RootUnreadable(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

/// 走査で検出した、1つの棋譜のファイル。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KifuFile {
    pub path: PathBuf,
    /// 拡張子が示す形式。内容の形式と一致しない場合がある
    pub format: KifuFormat,
    pub size: u64,
    /// 更新時刻。UNIX エポックからのミリ秒で、取得できない場合は0である
    pub mtime_ms: u64,
}

impl KifuFile {
    /// 大きさと更新時刻が等しい場合に `true` を返す。
    ///
    /// パスは比較しない。UTF-8 ではない名前のパスは、キャッシュから復元すると、元のパスと一致しない。
    pub fn is_unchanged(&self, current: &Self) -> bool {
        self.size == current.size && self.mtime_ms == current.mtime_ms
    }

    /// `path` の棋譜の、現在の大きさと更新時刻を取得する。
    ///
    /// ファイルがない場合、ファイルではない場合、棋譜の拡張子ではない場合は `None` を返す。
    pub fn stat(path: &Path) -> Option<Self> {
        let format = KifuFormat::of_path(path)?;
        let metadata = fs::metadata(path).ok().filter(fs::Metadata::is_file)?;
        Some(Self::of(path, format, &metadata))
    }

    fn of(path: &Path, format: KifuFormat, metadata: &fs::Metadata) -> Self {
        let mtime_ms = metadata
            .modified()
            .ok()
            .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
            .map_or(0, |since| since.as_millis() as u64);
        Self {
            path: path.to_path_buf(),
            format,
            size: metadata.len(),
            mtime_ms,
        }
    }
}

/// `scan` の結果。
///
/// `is_partial` が `true` の場合、`files` にない棋譜は、削除されたとは限らない。
#[derive(Debug)]
pub struct Scan {
    pub files: Vec<KifuFile>,
    /// 読み取れなかったフォルダまたはファイルのパス
    pub unreadable: Vec<String>,
    /// パスが分からない失敗があったかどうか
    pub unknown_gaps: bool,
}

impl Scan {
    /// 読み取れなかった場所がある場合に `true` を返す。パスが分からない失敗も含む。
    pub fn is_partial(&self) -> bool {
        !self.unreadable.is_empty() || self.unknown_gaps
    }
}

/// `scan` を、ブロックする処理のスレッドで実行する。異常終了した場合は `ScanError::Io` を返す。
pub async fn scan_in_background(root: &Path) -> Result<Scan, ScanError> {
    let root = root.to_path_buf();
    tokio::task::spawn_blocking(move || scan(&root))
        .await
        .unwrap_or_else(|e| Err(ScanError::Io(std::io::Error::other(e))))
}

/// `root` の下にある棋譜のファイルを列挙する。OS が管理のために作成するファイルは含めない。
///
/// 戻り値のパスは、`root` のシンボリックリンクを解決した表記である。
/// 一部の場所を読み取れない場合も `Ok` を返して、その場所を `Scan` に含める。
///
/// # エラー
///
/// `root` がない場合と、`root` を読み取れない場合に返す。
pub fn scan(root: &Path) -> Result<Scan, ScanError> {
    if !root.exists() {
        return Err(ScanError::RootNotFound(root.display().to_string()));
    }
    let unreadable_root = || ScanError::RootUnreadable(root.display().to_string());
    let canonical = root.canonicalize().map_err(|_| unreadable_root())?;

    let mut found = Scan {
        files: Vec::new(),
        unreadable: Vec::new(),
        unknown_gaps: false,
    };
    let entries = WalkDir::new(plain_spelling(&canonical))
        .into_iter()
        .filter_entry(|entry| !is_ignored(entry));
    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(e) if e.depth() == 0 => return Err(unreadable_root()),
            Err(e) => {
                match e.path() {
                    Some(path) => found.unreadable.push(path.display().to_string()),
                    // walkdir は、フォルダの中の項目の取得が途中で失敗した場合、パスがないエラーを返す。
                    None => found.unknown_gaps = true,
                }
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let Some(format) = KifuFormat::of_path(path) else {
            continue;
        };
        match fs::metadata(path) {
            Ok(metadata) => found.files.push(KifuFile::of(path, format, &metadata)),
            Err(_) => found.unreadable.push(path.display().to_string()),
        }
    }
    Ok(found)
}

fn is_ignored(entry: &DirEntry) -> bool {
    let name = entry.file_name();
    entry.depth() > 0
        && (is_os_bookkeeping(name)
            || (entry.file_type().is_dir() && IGNORED_DIRS.iter().any(|ignored| name == *ignored)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::dir::temp_dir;

    fn found(unreadable: &[&str], unknown_gaps: bool) -> Scan {
        Scan {
            files: Vec::new(),
            unreadable: unreadable.iter().map(|s| (*s).to_owned()).collect(),
            unknown_gaps,
        }
    }

    #[test]
    fn any_place_that_could_not_be_read_makes_the_scan_partial() {
        assert!(!found(&[], false).is_partial());
        assert!(found(&["/w/closed"], false).is_partial());
        assert!(
            found(&[], true).is_partial(),
            "場所の分からない失敗を見落としている"
        );
    }

    #[test]
    fn a_workspace_named_like_an_ignored_folder_is_scanned() {
        let dir = temp_dir("scan-root-name");
        for ignored in IGNORED_DIRS {
            let root = dir.join(ignored);
            fs::create_dir_all(&root).expect("作れない");
            fs::write(root.join("a.kif"), b"x").expect("書けない");

            assert_eq!(
                scan(&root).expect("走査できない").files.len(),
                1,
                "{ignored}"
            );
        }
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn only_kifu_files_outside_the_ignored_folders_are_found() {
        let dir = temp_dir("scan-kinds");
        for name in [
            "a.kif",
            "sub/b.KI2",
            "sub/c.txt",
            "._a.kif",
            ".git/d.kif",
            "node_modules/e.kif",
            "sub/target/f.kif",
            "Target/g.csa",
        ] {
            let path = dir.join(name);
            fs::create_dir_all(path.parent().expect("親")).expect("作れない");
            fs::write(path, b"x").expect("書けない");
        }

        let scanned = scan(&dir).expect("走査できない");
        let root = plain_spelling(&dir.canonicalize().expect("解決できない")).into_owned();
        let mut names: Vec<PathBuf> = scanned
            .files
            .iter()
            .map(|f| f.path.strip_prefix(&root).expect("ルートの外").into())
            .collect();
        names.sort();
        let _ = fs::remove_dir_all(&dir);

        assert_eq!(
            names,
            ["Target/g.csa", "a.kif", "sub/b.KI2"].map(PathBuf::from)
        );
        assert!(!scanned.is_partial());
    }

    #[test]
    fn a_missing_root_is_not_an_empty_scan() {
        let dir = temp_dir("scan-missing");
        assert!(matches!(
            scan(&dir.join("gone")),
            Err(ScanError::RootNotFound(_))
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_stat_sees_what_the_scan_sees_and_nothing_that_is_not_a_kifu_file() {
        let dir = temp_dir("scan-restat");
        fs::write(dir.join("a.kif"), b"12345").expect("書けない");
        fs::write(dir.join("a.txt"), b"1").expect("書けない");
        fs::create_dir(dir.join("d.kif")).expect("作れない");

        let scanned = scan(&dir).expect("走査できない").files;
        let restated = KifuFile::stat(&scanned[0].path);
        let nothing = ["a.txt", "d.kif", "gone.kif"].map(|name| KifuFile::stat(&dir.join(name)));
        let _ = fs::remove_dir_all(&dir);

        assert_eq!(restated.as_ref(), Some(&scanned[0]));
        assert_eq!(scanned[0].size, 5);
        assert_eq!(nothing, [None, None, None]);
    }

    #[cfg(unix)]
    mod permissions {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        fn scan_with_mode(dir: &Path, place: &Path, mode: u32) -> Result<Scan, ScanError> {
            fs::set_permissions(place, fs::Permissions::from_mode(mode)).expect("権限を落とす");
            let scanned = scan(dir);
            fs::set_permissions(place, fs::Permissions::from_mode(0o755)).expect("権限を戻す");
            let _ = fs::remove_dir_all(dir);
            scanned
        }

        #[test]
        fn a_file_that_cannot_be_stat_ed_is_counted_as_unreadable() {
            let dir = temp_dir("scan-stat");
            fs::create_dir_all(dir.join("sub")).expect("テスト用のディレクトリ");
            fs::write(dir.join("sub/a.kif"), b"x").expect("下ごしらえ");

            let scanned = scan_with_mode(&dir, &dir.join("sub"), 0o444).expect("走査");

            assert!(
                scanned.is_partial(),
                "辿れないディレクトリの中身を数え落としている: {scanned:?}"
            );
        }

        #[test]
        fn an_unreadable_root_is_an_error_not_an_empty_scan() {
            let dir = temp_dir("scan-root");
            fs::write(dir.join("a.kif"), b"x").expect("下ごしらえ");

            let scanned = scan_with_mode(&dir, &dir, 0o000);

            assert!(
                matches!(scanned, Err(ScanError::RootUnreadable(_))),
                "読めない root が 0件として返っている: {scanned:?}"
            );
        }
    }
}
