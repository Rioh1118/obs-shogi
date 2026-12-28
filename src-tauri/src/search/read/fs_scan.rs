//! ワークスペースにある棋譜のファイルを列挙して、前回の走査との差分を計算する処理。
//!
//! ファイルの内容は読み取らない。変更の有無は、大きさと更新時刻だけで判定する。
//! 棋譜の読み取りの方法を変更した場合は、`CACHE_VERSION` を増やさないと、変更していない棋譜が読み取り直されない。

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};

use ::fs::path::{is_os_bookkeeping, plain_spelling};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use walkdir::{DirEntry, WalkDir};

/// ワークスペースの全体を走査できない理由。英語の内部の文なので、画面に表示しない。
///
/// 一部の場所を読み取れない場合は、エラーではなく `Scanned` の値で示す。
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

/// 棋譜の形式。拡張子だけで判定するので、内容の形式と一致しない場合がある。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum KifuKind {
    Kif,
    Ki2,
    Csa,
    Jkf,
}

impl KifuKind {
    /// 拡張子に対応する形式を返す。大文字と小文字を区別しない。棋譜の拡張子ではない場合は `None` を返す。
    #[inline]
    pub fn from_path(path: &Path) -> Option<Self> {
        let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
        match ext.as_str() {
            "kif" => Some(Self::Kif),
            "ki2" => Some(Self::Ki2),
            "csa" => Some(Self::Csa),
            "jkf" => Some(Self::Jkf),
            _ => None,
        }
    }
}

/// 走査で検出した、1つの棋譜のファイル。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileRecord {
    pub path: PathBuf,
    pub kind: KifuKind,
    pub size: u64,
    /// 更新時刻。UNIX エポックからのミリ秒で、取得できない場合は0である
    pub mtime_ms: u128,
}

/// 1回の走査の結果。次の走査の結果と比較するために保存する。
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScanSnapshot {
    /// キーは `path_key` の戻り値である
    pub by_path: HashMap<String, FileRecord>,
    pub root_dir: PathBuf,
}

/// 2つの走査の結果の差分。
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScanDiff {
    pub added: Vec<FileRecord>,
    pub modified: Vec<FileRecord>,
    /// `ScanSnapshot::by_path` のキー
    pub removed: Vec<String>,
}

/// 走査の対象の条件。
#[derive(Debug, Clone)]
pub struct ScanOptions {
    /// 走査しないフォルダの名前。大文字と小文字を区別する
    pub ignore_dir_names: HashSet<String>,
    pub follow_links: bool,
}

impl Default for ScanOptions {
    fn default() -> Self {
        let mut ignore = HashSet::new();
        ignore.insert(".git".to_string());
        ignore.insert("node_modules".to_string());
        ignore.insert("target".to_string());
        Self {
            ignore_dir_names: ignore,
            follow_links: false,
        }
    }
}

/// `scan_kifu_files` の結果。
///
/// `is_partial` が `true` の場合、`files` にない棋譜は、削除されたとは限らない。
#[derive(Debug)]
pub struct Scanned {
    pub files: Vec<FileRecord>,
    /// 読み取れなかったフォルダまたはファイルのパス
    pub unreadable: Vec<String>,
    /// パスが分からない失敗があったかどうか。`true` の場合、呼び出し側は、この走査の結果で棋譜を削除しない
    pub unknown_gaps: bool,
}

impl Scanned {
    /// 読み取れなかった場所がある場合に `true` を返す。パスが分からない失敗も含む。
    pub fn is_partial(&self) -> bool {
        !self.unreadable.is_empty() || self.unknown_gaps
    }
}

/// `root_dir` の下にある棋譜のファイルを列挙する。OS が管理のために作成するファイルは含めない。
///
/// 戻り値のパスは、`root_dir` のシンボリックリンクを解決した表記である。
/// 一部の場所を読み取れない場合も `Ok` を返して、その場所を `Scanned` に含める。
///
/// # エラー
///
/// `root_dir` がない場合と、`root_dir` を読み取れない場合に返す。
pub fn scan_kifu_files(root_dir: &Path, opts: &ScanOptions) -> Result<Scanned, ScanError> {
    if !root_dir.exists() {
        return Err(ScanError::RootNotFound(root_dir.display().to_string()));
    }

    let canonical_root = root_dir
        .canonicalize()
        .map_err(|_| ScanError::RootUnreadable(root_dir.display().to_string()))?;
    let root_dir = plain_spelling(&canonical_root);

    let walker = WalkDir::new(&root_dir)
        .follow_links(opts.follow_links)
        .into_iter()
        .filter_entry(|e| !should_skip(e, opts));

    let mut out = Vec::new();
    let mut unreadable: Vec<String> = Vec::new();
    let mut unknown_gaps = false;

    for entry in walker {
        let entry = match entry {
            Ok(e) => e,
            Err(e) => {
                if e.depth() == 0 {
                    return Err(ScanError::RootUnreadable(root_dir.display().to_string()));
                }
                match e.path() {
                    Some(path) => unreadable.push(path.display().to_string()),
                    // walkdir は、フォルダの中の項目の取得が途中で失敗した場合、パスがないエラーを返す。
                    None => unknown_gaps = true,
                }
                continue;
            }
        };

        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();

        let Some(kind) = KifuKind::from_path(path) else {
            continue;
        };

        let meta = match fs::metadata(path) {
            Ok(m) => m,
            Err(_) => {
                unreadable.push(path.display().to_string());
                continue;
            }
        };

        let (size, mtime_ms) = size_and_mtime(&meta);

        out.push(FileRecord {
            path: path.to_path_buf(),
            kind,
            size,
            mtime_ms,
        });
    }

    Ok(Scanned {
        files: out,
        unreadable,
        unknown_gaps,
    })
}

/// `unreadable` の場所と、その下にある棋譜を、`prev` から `next` にコピーする。`next` にある棋譜は変更しない。
///
/// `diff_snapshot` より前に呼び出す。呼び出さないと、読み取れなかった棋譜が、削除された棋譜として扱われる。
/// 戻り値は、棋譜をコピーした場所の集合である。コピーした棋譜のキーではない。
pub fn carry_over_unreadable(
    prev: &ScanSnapshot,
    next: &mut ScanSnapshot,
    unreadable: &[String],
) -> HashSet<String> {
    if unreadable.is_empty() {
        return HashSet::new();
    }
    let blocked: HashSet<&str> = unreadable.iter().map(|u| u.trim_end_matches('/')).collect();

    let mut carried_places = HashSet::new();
    let mut carried_keys = Vec::new();
    for (key, rec) in &prev.by_path {
        if next.by_path.contains_key(key) {
            continue;
        }
        let Some(place) = Path::new(key)
            .ancestors()
            .find(|a| blocked.contains(a.to_string_lossy().as_ref()))
        else {
            continue;
        };
        carried_places.insert(place.to_string_lossy().into_owned());
        carried_keys.push((key.clone(), rec.clone()));
    }
    for (key, rec) in carried_keys {
        next.by_path.insert(key, rec);
    }
    carried_places
}

#[inline]
fn should_skip(entry: &DirEntry, opts: &ScanOptions) -> bool {
    if entry.depth() > 0 && is_os_bookkeeping(entry.file_name()) {
        return true;
    }
    if !entry.file_type().is_dir() {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    opts.ignore_dir_names.contains(name.as_ref())
}

#[inline]
fn size_and_mtime(meta: &fs::Metadata) -> (u64, u128) {
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| system_time_to_unix_ms(t).ok())
        .unwrap_or(0);
    (meta.len(), mtime_ms)
}

/// 1つの棋譜の大きさと更新時刻を取得し直す。ファイルがない場合と、ファイルではない場合は `None` を返す。
pub fn restat(prev: &FileRecord) -> Option<FileRecord> {
    let meta = fs::metadata(&prev.path).ok().filter(|m| m.is_file())?;
    let (size, mtime_ms) = size_and_mtime(&meta);
    Some(FileRecord {
        size,
        mtime_ms,
        ..prev.clone()
    })
}

fn system_time_to_unix_ms(t: SystemTime) -> Result<u128, std::time::SystemTimeError> {
    Ok(t.duration_since(SystemTime::UNIX_EPOCH)?.as_millis())
}

/// 走査で検出した棋譜から、`ScanSnapshot` を作成する。
pub fn snapshot_from_records(root_dir: &Path, records: Vec<FileRecord>) -> ScanSnapshot {
    let mut map = HashMap::with_capacity(records.len());
    for r in records {
        map.insert(path_key(&r.path), r);
    }
    ScanSnapshot {
        root_dir: root_dir.to_path_buf(),
        by_path: map,
    }
}

/// 2つの走査の結果の差分を返す。
///
/// 大きさと更新時刻が等しいファイルは、内容が異なっていても、変更されていないファイルとして扱う。
pub fn diff_snapshot(prev: &ScanSnapshot, next: &ScanSnapshot) -> ScanDiff {
    let mut diff = ScanDiff::default();

    for (k, r_next) in &next.by_path {
        match prev.by_path.get(k) {
            None => diff.added.push(r_next.clone()),
            Some(r_prev) => {
                if r_prev.size != r_next.size || r_prev.mtime_ms != r_next.mtime_ms {
                    diff.modified.push(r_next.clone());
                }
            }
        }
    }

    for k in prev.by_path.keys() {
        if !next.by_path.contains_key(k) {
            diff.removed.push(k.clone());
        }
    }

    diff
}

/// パスを `ScanSnapshot::by_path` のキーに変換する。
///
/// 正規化しないので、同じファイルでも表記が異なるパスは、別のキーになる。キーは索引のキャッシュに保存する。
#[inline]
pub fn path_key(p: &Path) -> String {
    p.to_string_lossy().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(path: &str, size: u64, mtime_ms: u128) -> FileRecord {
        FileRecord {
            path: PathBuf::from(path),
            kind: KifuKind::Kif,
            size,
            mtime_ms,
        }
    }

    fn snap(records: Vec<FileRecord>) -> ScanSnapshot {
        snapshot_from_records(Path::new("/tmp/root"), records)
    }

    #[test]
    fn a_changed_size_counts_as_modified() {
        let d = diff_snapshot(
            &snap(vec![rec("/tmp/root/a.kif", 10, 1)]),
            &snap(vec![rec("/tmp/root/a.kif", 11, 1)]),
        );
        assert_eq!(d.modified.len(), 1, "大きさの変化を見ていない");
        assert!(d.added.is_empty() && d.removed.is_empty());
    }

    #[test]
    fn a_changed_mtime_counts_as_modified() {
        let d = diff_snapshot(
            &snap(vec![rec("/tmp/root/a.kif", 10, 1)]),
            &snap(vec![rec("/tmp/root/a.kif", 10, 2)]),
        );
        assert_eq!(d.modified.len(), 1, "時刻の変化を見ていない");
    }

    #[test]
    fn the_same_size_and_mtime_is_treated_as_unchanged() {
        let d = diff_snapshot(
            &snap(vec![rec("/tmp/root/a.kif", 10, 1)]),
            &snap(vec![rec("/tmp/root/a.kif", 10, 1)]),
        );
        assert!(
            d.modified.is_empty(),
            "中身を見ていないはずなのに変化を報告している"
        );
    }

    #[test]
    fn added_and_removed_are_not_confused() {
        let d = diff_snapshot(
            &snap(vec![rec("/tmp/root/gone.kif", 1, 1)]),
            &snap(vec![rec("/tmp/root/new.kif", 1, 1)]),
        );

        assert_eq!(d.added.len(), 1, "増えた側が違う");
        assert_eq!(d.added[0].path, PathBuf::from("/tmp/root/new.kif"));
        assert_eq!(d.removed, vec!["/tmp/root/gone.kif".to_owned()]);
        assert!(d.modified.is_empty());
    }

    #[test]
    fn the_kind_comes_from_the_extension_alone() {
        assert_eq!(
            KifuKind::from_path(Path::new("/tmp/a.KIF")),
            Some(KifuKind::Kif),
            "大文字の拡張子を落としている"
        );
        assert_eq!(
            KifuKind::from_path(Path::new("/tmp/a.csa")),
            Some(KifuKind::Csa)
        );
        assert_eq!(KifuKind::from_path(Path::new("/tmp/a.txt")), None);
        assert_eq!(KifuKind::from_path(Path::new("/tmp/noext")), None);
    }

    fn scanned(unreadable: &[&str], unknown_gaps: bool) -> Scanned {
        Scanned {
            files: Vec::new(),
            unreadable: unreadable.iter().map(|s| (*s).to_string()).collect(),
            unknown_gaps,
        }
    }

    #[test]
    fn a_scan_with_only_placeless_failures_is_still_partial() {
        assert!(
            scanned(&[], true).is_partial(),
            "場所の分からない失敗を見落としている"
        );
    }

    #[test]
    fn a_scan_that_read_everything_is_not_partial() {
        assert!(!scanned(&[], false).is_partial());
    }

    #[test]
    fn a_scan_with_an_unreadable_place_is_partial() {
        assert!(scanned(&["/w/closed"], false).is_partial());
    }

    #[cfg(unix)]
    #[test]
    fn a_file_under_an_unreadable_place_is_not_reported_as_removed() {
        use std::os::unix::fs::PermissionsExt;

        let dir = test_support::dir::temp_dir("scan-carry");
        std::fs::create_dir_all(dir.join("closed")).expect("テスト用のディレクトリ");
        std::fs::create_dir_all(dir.join("open")).expect("テスト用のディレクトリ");
        std::fs::write(dir.join("closed/a.kif"), b"x").expect("下ごしらえ");
        std::fs::write(dir.join("closed/b.kif"), b"x").expect("下ごしらえ");
        std::fs::write(dir.join("open/b.kif"), b"x").expect("下ごしらえ");
        std::fs::write(dir.join("open/gone.kif"), b"x").expect("下ごしらえ");

        let before = scan_kifu_files(&dir, &ScanOptions::default()).expect("1回目");
        assert!(before.unreadable.is_empty(), "まだ読める");
        let prev = snapshot_from_records(&dir, before.files);
        assert_eq!(prev.by_path.len(), 4);

        std::fs::remove_file(dir.join("open/gone.kif")).expect("削除");
        std::fs::set_permissions(dir.join("closed"), std::fs::Permissions::from_mode(0o000))
            .expect("権限を落とす");

        let after = scan_kifu_files(&dir, &ScanOptions::default()).expect("2回目");
        let mut next = snapshot_from_records(&dir, after.files);
        let carried = carry_over_unreadable(&prev, &mut next, &after.unreadable);
        let diff = diff_snapshot(&prev, &next);

        let _ =
            std::fs::set_permissions(dir.join("closed"), std::fs::Permissions::from_mode(0o755));
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(
            carried.len(),
            1,
            "場所ではなく鍵を返している（2件の棋譜に対して場所は1つ）。carried={carried:?}"
        );
        assert!(
            carried.contains(&after.unreadable[0]),
            "引き継げた場所の綴りが `unreadable` と揃っていない。carried={:?} unreadable={:?}",
            carried,
            after.unreadable
        );
        assert!(
            after.unreadable[0].ends_with("/closed"),
            "引き継いだ場所が `closed` でない: {:?}",
            after.unreadable
        );
        assert_eq!(
            diff.removed.len(),
            1,
            "読める場所の削除だけが当たるべき。removed={:?}",
            diff.removed
        );
        assert!(
            diff.removed[0].contains("gone.kif"),
            "当たった削除が違う: {:?}",
            diff.removed
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_stat_ed_is_counted_as_unreadable() {
        use std::os::unix::fs::PermissionsExt;

        let dir = test_support::dir::temp_dir("scan-stat");
        std::fs::create_dir_all(dir.join("sub")).expect("テスト用のディレクトリ");
        std::fs::write(dir.join("sub/a.kif"), b"x").expect("下ごしらえ");

        std::fs::set_permissions(dir.join("sub"), std::fs::Permissions::from_mode(0o444))
            .expect("権限を落とす");
        let scanned = scan_kifu_files(&dir, &ScanOptions::default()).expect("走査");
        let _ = std::fs::set_permissions(dir.join("sub"), std::fs::Permissions::from_mode(0o755));
        let _ = std::fs::remove_dir_all(&dir);

        assert!(
            scanned.is_partial(),
            "辿れないディレクトリの中身を数え落としている。files={:?}",
            scanned.files.len()
        );
    }

    #[cfg(unix)]
    #[test]
    fn an_unreadable_root_is_an_error_not_an_empty_scan() {
        use std::os::unix::fs::PermissionsExt;

        let dir = test_support::dir::temp_dir("scan-root");
        std::fs::write(dir.join("a.kif"), b"x").expect("下ごしらえ");
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o000))
            .expect("権限を落とす");

        let got = scan_kifu_files(&dir, &ScanOptions::default());

        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755));
        let _ = std::fs::remove_dir_all(&dir);

        assert!(
            matches!(got, Err(ScanError::RootUnreadable(_))),
            "読めない root が 0件として返っている: {got:?}"
        );
    }
}
