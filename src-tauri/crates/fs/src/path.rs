//! パスと名前の検査と、比較または表示に使用するパスの表記への変換。

use std::borrow::Cow;
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::error::{FsError, FsErrorCode};

/// 小文字に変換した拡張子を返す。拡張子がない場合と、UTF-8 ではない場合は `None` を返す。
pub fn lowercase_extension(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|s| s.to_lowercase())
}

/// 名前の拡張子が、アプリが読み書きする棋譜の形式であるかを返す。大文字と小文字は区別しない。
pub fn is_kifu_file(path: &Path) -> bool {
    matches!(
        lowercase_extension(path).as_deref(),
        Some("kif") | Some("ki2") | Some("jkf") | Some("csa")
    )
}

/// `path` への書き込みが、棋譜のファイルを変更するかを返す。
///
/// シンボリックリンクの場合は、リンク先の拡張子も棋譜である場合だけ `true` を返す。
/// パスを解決できない場合は、`path` の名前だけで判定する。
pub fn writes_into_kifu_file(path: &Path) -> bool {
    if !is_kifu_file(path) {
        return false;
    }
    match fs::canonicalize(path) {
        Ok(target) => is_kifu_file(&target),
        Err(_) => true,
    }
}

// Windows が名前に使用することを禁止している文字。`/` と `\` は `validate_basename` が検査する
// （<https://learn.microsoft.com/windows/win32/fileio/naming-a-file>）。
const WINDOWS_RESERVED_CHARACTERS: [char; 7] = [':', '*', '?', '"', '<', '>', '|'];

/// OS が管理のために作成するファイルまたはフォルダの名前であるかを返す。大文字と小文字は区別しない。
pub fn is_os_bookkeeping(name: &OsStr) -> bool {
    // `._` は、macOS が拡張属性を保存するファイルの名前の先頭である。`.trash-` は、Linux のデスクトップ環境が
    // 削除した項目を保存する、ボリュームごとのフォルダの名前（`.Trash-<UID>`）の先頭である。
    const FOLDERS: [&str; 7] = [
        "$recycle.bin",
        "system volume information",
        ".trashes",
        ".trash",
        ".spotlight-v100",
        ".fseventsd",
        ".temporaryitems",
    ];
    let name = name.to_string_lossy().to_lowercase();
    name.starts_with("._") || name.starts_with(".trash-") || FOLDERS.contains(&name.as_str())
}

/// 1つのファイルまたはフォルダの名前であるかを検査して、前後の空白を削除した名前を返す。
///
/// パスは、引数ではなく、戻り値の名前から作成する。Windows で使用できない文字は拒否しない。
/// 新しく作成する名前は `validate_new_name` で検査する。
///
/// # エラー
///
/// 空の場合は `InvalidNameEmpty`、`.` と `..` の場合は `InvalidNameReserved`、
/// 区切り文字を含む場合は `InvalidNameSeparator`、NUL を含む場合は `InvalidNameControl` を返す。
pub fn validate_basename(name: &str) -> Result<String, FsError> {
    let trimmed = name.trim();

    if trimmed.is_empty() {
        return Err(FsError::new(FsErrorCode::InvalidNameEmpty, "name is empty"));
    }
    if trimmed == "." || trimmed == ".." {
        return Err(FsError::new(
            FsErrorCode::InvalidNameReserved,
            "name is a reserved path segment",
        ));
    }
    let mut components = Path::new(trimmed).components();
    if !matches!(
        (components.next(), components.next()),
        (Some(Component::Normal(_)), None)
    ) {
        return Err(FsError::new(
            FsErrorCode::InvalidNameSeparator,
            "name is not a single path component",
        ));
    }

    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err(FsError::new(
            FsErrorCode::InvalidNameSeparator,
            "name contains a path separator",
        ));
    }
    if trimmed.contains('\0') {
        return Err(FsError::new(
            FsErrorCode::InvalidNameControl,
            "name contains a NUL byte",
        ));
    }
    Ok(trimmed.to_string())
}

/// 新しく作成する名前と、変更した後の名前を検査して、前後の空白を削除した名前を返す。
///
/// 全部の OS で、Windows で使用できない文字を拒否する。末尾の `.` と、予約済みのデバイス名は拒否しない。
/// 既存のファイルの保存には使用しない。
///
/// # エラー
///
/// `validate_basename` のエラーに加えて、制御文字を含む場合は `InvalidNameControl`、
/// Windows で使用できない文字を含む場合は `InvalidNameCharacter` を返す。
pub fn validate_new_name(name: &str) -> Result<String, FsError> {
    let trimmed = validate_basename(name)?;
    if trimmed.chars().any(char::is_control) {
        return Err(FsError::new(
            FsErrorCode::InvalidNameControl,
            "name contains a control character",
        ));
    }
    if trimmed.contains(WINDOWS_RESERVED_CHARACTERS) {
        return Err(FsError::new(
            FsErrorCode::InvalidNameCharacter,
            "name contains a character Windows does not allow",
        ));
    }
    Ok(trimmed)
}

/// `target` が `root` と同じであるか、`root` の中にあるかを、パスの要素の単位で判定する。
///
/// パスを解決しないので、引数には2つとも `canonicalize_for_compare` の戻り値を使用する。
pub fn is_under(root: &Path, target: &Path) -> bool {
    target.starts_with(root)
}

/// 比較に使用する、シンボリックリンクを解決した絶対パスを返す。
///
/// `target` がない場合は、解決した親のフォルダに `target` の名前を連結して返す。
///
/// # エラー
///
/// 親のフォルダまたは名前を取得できないパス（例: 存在しない `x/..`）の場合は `InvalidPath`、
/// 親のフォルダが存在しない場合は `NotFound`、親のフォルダを解決できない他の場合は、OS のエラーに対応する種類を返す。
/// どの失敗でも、`path` に `target` を設定する。
pub fn canonicalize_for_compare(target: &Path) -> Result<PathBuf, FsError> {
    let attach =
        |e: std::io::Error| FsError::from(e).with_path(target.to_string_lossy().to_string());

    if target.exists() {
        return fs::canonicalize(target).map_err(attach);
    }
    let parent = target.parent().ok_or_else(|| {
        FsError::new(FsErrorCode::InvalidPath, "no parent")
            .with_path(target.to_string_lossy().to_string())
    })?;
    let name = target.file_name().ok_or_else(|| {
        FsError::new(FsErrorCode::InvalidPath, "no filename")
            .with_path(target.to_string_lossy().to_string())
    })?;
    Ok(fs::canonicalize(parent).map_err(attach)?.join(name))
}

/// `fs::canonicalize` が Windows で付ける `\\?\` を削除した、表示と保存に使用するパスを返す。
///
/// 削除すると別の場所を指す可能性があるパスは、変更しないで返す。
/// `fs::canonicalize` の戻り値と比較するパスには使用しない。
pub fn plain_spelling(canonical: &Path) -> Cow<'_, Path> {
    let simplified = dunce::simplified(canonical);
    match simplified.to_str().and_then(unc_without_verbatim) {
        Some(plain) => Cow::Owned(PathBuf::from(plain)),
        None => Cow::Borrowed(simplified),
    }
}

// Windows は `\\?\` で開始するパスを、解釈しないで使用する。`\\?\` がないパスでは、要素の末尾の `.` と空白を
// 削除して、予約済みのデバイス名をデバイスとして扱い、終端の NUL を含めて260文字までに制限する
// （<https://learn.microsoft.com/windows/win32/fileio/naming-a-file>）。
fn unc_without_verbatim(path: &str) -> Option<String> {
    const MAX_PATH: usize = 260;
    let rest = path.strip_prefix(r"\\?\UNC\")?;
    let plain = format!(r"\\{rest}");
    let every_part_survives = rest
        .trim_end_matches('\\')
        .split('\\')
        .all(|part| !part.is_empty() && !part.ends_with(['.', ' ']) && !is_device_name(part));
    (every_part_survives && plain.encode_utf16().count() < MAX_PATH).then_some(plain)
}

fn is_device_name(part: &str) -> bool {
    const DEVICES: [&str; 4] = ["CON", "PRN", "AUX", "NUL"];
    let stem = part
        .split('.')
        .next()
        .unwrap_or(part)
        .trim_end()
        .to_ascii_uppercase();
    DEVICES.contains(&stem.as_str())
        || ["COM", "LPT"].iter().any(|kind| {
            stem.strip_prefix(kind)
                .is_some_and(|n| n.len() == 1 && n.as_bytes()[0].is_ascii_digit() && n != "0")
        })
}

/// シンボリックリンクを解決した絶対パスを、`plain_spelling` の表記で返す。
///
/// # エラー
///
/// `path` がない場合と、解決できない場合に返す。
pub fn resolved_spelling(path: &Path) -> std::io::Result<PathBuf> {
    Ok(plain_spelling(&fs::canonicalize(path)?).into_owned())
}

/// `dest` が `src` と同じであるか、`src` の中にあるかを、シンボリックリンクを解決して判定する。
///
/// # エラー
///
/// `canonicalize_for_compare` のエラーを返す。
pub fn is_move_into_itself(src: &Path, dest: &Path) -> Result<bool, FsError> {
    Ok(is_under(
        &canonicalize_for_compare(src)?,
        &canonicalize_for_compare(dest)?,
    ))
}

/// 拡張子が変わる名前の変更を拒否する。大文字と小文字の違いは許可する。
///
/// # エラー
///
/// 拡張子が異なる場合は `ExtensionChanged` を返して、`path` に `dest` を設定する。
pub fn ensure_same_extension(src: &Path, dest: &Path) -> Result<(), FsError> {
    if lowercase_extension(src) != lowercase_extension(dest) {
        return Err(FsError::new(
            FsErrorCode::ExtensionChanged,
            "cannot change the kifu extension",
        )
        .with_path(dest.to_string_lossy().to_string()));
    }
    Ok(())
}

// TODO(#1090): `path` が、名前を変更する項目と同じ項目である場合は、エラーを返さない。現在は、
// 大文字と小文字を区別しない APFS で、大文字と小文字だけを変更する名前の変更を、`AlreadyExists` で拒否する。
/// `path` に項目がないことを確認する。リンク先がないシンボリックリンクは、項目がないと判定する。
///
/// # エラー
///
/// 項目がある場合は `AlreadyExists` を返して、`existing_path` に `path` を設定する。
pub fn ensure_not_exists(path: &Path) -> Result<(), FsError> {
    if path.exists() {
        return Err(
            FsError::new(FsErrorCode::AlreadyExists, "destination already exists")
                .with_existing_path(path.to_string_lossy().to_string()),
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_extension_accepts_only_an_unchanged_extension() {
        let same = |src: &str, dest: &str| ensure_same_extension(Path::new(src), Path::new(dest));

        assert!(same("/r/a.kif", "/r/b.kif").is_ok());
        assert!(same("/r/a.KIF", "/r/a.kif").is_ok());

        let refused = same("/r/a.kif", "/r/a.csa").unwrap_err();
        assert!(matches!(refused.code, FsErrorCode::ExtensionChanged));
        assert_eq!(refused.path.as_deref(), Some("/r/a.csa"));
    }

    #[test]
    fn returns_the_name_that_will_be_used() {
        assert_eq!(validate_basename("  研究.kif  ").unwrap(), "研究.kif");
    }

    #[test]
    fn rejects_names_that_are_not_a_single_segment() {
        for name in ["", "   ", ".", "..", "a/b", "a\\b", "a\0b"] {
            assert!(
                validate_basename(name).is_err(),
                "{name:?} を通してはいけない"
            );
        }
    }

    #[test]
    fn treats_the_root_as_a_boundary_of_path_segments() {
        let root = Path::new("/root");

        assert!(is_under(root, Path::new("/root")));
        assert!(is_under(root, Path::new("/root/a/b.kif")));
        assert!(!is_under(root, Path::new("/root2/a.kif")));
        assert!(!is_under(root, Path::new("/etc/passwd")));
        assert!(!is_under(root, Path::new("/")));
    }

    #[test]
    fn rejects_moving_a_directory_into_itself() {
        let src = Path::new("/root/a");

        assert!(is_under(src, Path::new("/root/a")));
        assert!(is_under(src, Path::new("/root/a/b/a")));
        assert!(!is_under(src, Path::new("/root/ab/a")));
        assert!(!is_under(src, Path::new("/root/b/a")));
    }

    #[test]
    fn a_kifu_named_link_to_another_kind_of_file_is_not_a_kifu_to_write() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-kifu-link-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).expect("作れない");
        fs::write(tmp.join("memo.txt"), b"memo").expect("書けない");
        fs::write(tmp.join("a.csa"), b"").expect("書けない");

        #[cfg(unix)]
        let linked = {
            use std::os::unix::fs::symlink;
            symlink(tmp.join("memo.txt"), tmp.join("memo.kif")).is_ok()
                && symlink(tmp.join("a.csa"), tmp.join("a.kif")).is_ok()
                && symlink(tmp.join("gone.kif"), tmp.join("dangling.kif")).is_ok()
        };
        #[cfg(windows)]
        let linked = {
            use std::os::windows::fs::symlink_file;
            symlink_file(tmp.join("memo.txt"), tmp.join("memo.kif")).is_ok()
                && symlink_file(tmp.join("a.csa"), tmp.join("a.kif")).is_ok()
                && symlink_file(tmp.join("gone.kif"), tmp.join("dangling.kif")).is_ok()
        };
        if linked {
            assert!(
                !writes_into_kifu_file(&tmp.join("memo.kif")),
                "棋譜でないリンク先を、棋譜で上書きしてしまう"
            );
            assert!(writes_into_kifu_file(&tmp.join("a.kif")));
            assert!(
                writes_into_kifu_file(&tmp.join("dangling.kif")),
                "リンク先が無ければリンクの場所へ書くので、名前で決める"
            );
        }
        assert!(writes_into_kifu_file(&tmp.join("new.kif")));
        assert!(!writes_into_kifu_file(&tmp.join("memo.txt")));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn resolves_symlinks_before_deciding_a_move_into_itself() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-mv-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("a/b")).expect("作れない");

        #[cfg(unix)]
        std::os::unix::fs::symlink(tmp.join("a"), tmp.join("link")).expect("張れない");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(tmp.join("a"), tmp.join("link")).expect("張れない");

        let src = tmp.join("a");
        let dest = tmp.join("link").join("x");
        assert!(!is_under(&src, &dest), "字面では見逃す形であること");
        assert!(is_move_into_itself(&src, &dest).expect("判定できない"));

        let outside = tmp.join("c");
        assert!(!is_move_into_itself(&src, &outside).expect("判定できない"));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn rejects_characters_windows_does_not_allow_in_names() {
        let code = |name: &str| validate_new_name(name).map_err(|e| format!("{:?}", e.code));
        for name in ["10:30 対局.kif", "a*b", "a?b", "\"a\"", "a<b", "a>b", "a|b"] {
            assert_eq!(
                code(name),
                Err(format!("{:?}", FsErrorCode::InvalidNameCharacter)),
                "{name}"
            );
        }
        for name in ["a\u{1}b", "a\tb", "a\u{1f}b"] {
            assert_eq!(
                code(name),
                Err(format!("{:?}", FsErrorCode::InvalidNameControl)),
                "{name:?}"
            );
        }
        for name in [
            "10時30分 対局.kif",
            "相掛かり（研究）.kif",
            "#1 a+b=c.kif",
            "a'b&c.kif",
        ] {
            assert_eq!(code(name), Ok(name.to_string()));
        }
        assert_eq!(
            validate_basename("10:30 対局.kif").map_err(|e| format!("{:?}", e.code)),
            Ok("10:30 対局.kif".to_string())
        );
    }

    #[test]
    fn os_bookkeeping_is_told_by_name() {
        for name in [
            "._a.kif",
            "$RECYCLE.BIN",
            "System Volume Information",
            ".Trashes",
            ".Trash",
            ".Trash-1000",
            ".Spotlight-V100",
            ".fseventsd",
            ".TemporaryItems",
        ] {
            assert!(is_os_bookkeeping(OsStr::new(name)), "{name}");
        }
        for name in ["a.kif", ".研究", ".git", "_a.kif", "a._b.kif", "Trash"] {
            assert!(!is_os_bookkeeping(OsStr::new(name)), "{name}");
        }
    }

    #[test]
    fn reports_why_it_was_rejected() {
        let code = |name: &str| format!("{:?}", validate_basename(name).unwrap_err().code);
        assert_eq!(code(""), format!("{:?}", FsErrorCode::InvalidNameEmpty));
        assert_eq!(
            code(".."),
            format!("{:?}", FsErrorCode::InvalidNameReserved)
        );
        assert_eq!(
            code("a/b"),
            format!("{:?}", FsErrorCode::InvalidNameSeparator)
        );
        assert_eq!(
            code("a\0b"),
            format!("{:?}", FsErrorCode::InvalidNameControl)
        );
        assert_eq!(code("."), format!("{:?}", FsErrorCode::InvalidNameReserved));
        assert_eq!(
            code("a/"),
            format!("{:?}", FsErrorCode::InvalidNameSeparator)
        );
    }

    #[test]
    fn kifu_files_are_told_by_the_four_extensions_in_any_case() {
        for name in ["a.kif", "a.ki2", "a.jkf", "a.csa", "a.KIF", "a.Csa"] {
            assert!(is_kifu_file(Path::new(name)), "{name} を棋譜と見ていない");
        }
        for name in ["a.txt", "a.kifu", "a", "kif"] {
            assert!(!is_kifu_file(Path::new(name)), "{name} を棋譜と見た");
        }
    }

    #[test]
    fn an_existing_destination_is_reported_with_its_path() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-exists-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).expect("作れない");
        let taken = tmp.join("a.kif");
        fs::write(&taken, "").expect("書けない");

        let refused = ensure_not_exists(&taken).unwrap_err();
        assert!(matches!(refused.code, FsErrorCode::AlreadyExists));
        assert_eq!(
            refused.existing_path.as_deref(),
            Some(taken.to_string_lossy().as_ref())
        );
        assert!(ensure_not_exists(&tmp.join("b.kif")).is_ok());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn a_missing_parent_is_not_found_with_the_path() {
        let missing = std::env::temp_dir()
            .join(format!("obs-shogi-missing-{}", std::process::id()))
            .join("x")
            .join("a.kif");

        let error = canonicalize_for_compare(&missing).unwrap_err();
        assert!(
            matches!(error.code, FsErrorCode::NotFound),
            "{:?}",
            error.code
        );
        assert_eq!(
            error.path.as_deref(),
            Some(missing.to_string_lossy().as_ref())
        );

        let no_parent = canonicalize_for_compare(Path::new("")).unwrap_err();
        assert!(matches!(no_parent.code, FsErrorCode::InvalidPath));
        assert_eq!(no_parent.path.as_deref(), Some(""));
    }

    #[cfg(unix)]
    #[test]
    fn an_existing_path_is_resolved_through_its_symlink() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-canon-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("a")).expect("作れない");
        std::os::unix::fs::symlink(tmp.join("a"), tmp.join("link")).expect("張れない");

        let resolved = canonicalize_for_compare(&tmp.join("link")).expect("解けない");
        assert_eq!(resolved, fs::canonicalize(tmp.join("a")).unwrap());

        let _ = fs::remove_dir_all(&tmp);
    }
}

#[cfg(test)]
mod unc_tests {
    use super::*;

    #[test]
    fn a_network_share_loses_its_verbatim_prefix() {
        assert_eq!(
            unc_without_verbatim(r"\\?\UNC\nas\kifu\2026"),
            Some(r"\\nas\kifu\2026".to_string())
        );
        assert_eq!(
            unc_without_verbatim(r"\\?\UNC\nas\kifu\"),
            Some(r"\\nas\kifu\".to_string())
        );
        assert_eq!(
            plain_spelling(Path::new(r"\\?\UNC\nas\kifu")),
            Path::new(r"\\nas\kifu")
        );
    }

    #[test]
    fn a_share_path_that_would_change_meaning_is_kept() {
        for kept in [
            r"\\?\UNC\nas\kifu\研究.",
            r"\\?\UNC\nas\kifu\a \b",
            r"\\?\UNC\nas\kifu\nul.kif",
            r"\\?\UNC\nas\kifu\COM1",
            r"\\?\UNC\nas\kifu\..\x",
            r"\\?\UNC\nas\kifu\\x",
        ] {
            assert_eq!(unc_without_verbatim(kept), None, "{kept}");
        }
        let fits = format!(r"\\?\UNC\nas\kifu\{}", "a".repeat(248));
        assert_eq!(unc_without_verbatim(&fits).map(|p| p.len()), Some(259));
        let too_long = format!(r"\\?\UNC\nas\kifu\{}", "a".repeat(249));
        assert_eq!(unc_without_verbatim(&too_long), None);
    }

    #[test]
    fn names_that_only_look_like_devices_are_not_devices() {
        for name in ["CONSOLE", "COM10", "COM0", "nulls.kif", "LPT"] {
            assert!(!is_device_name(name), "{name}");
        }
        for name in ["con", "Aux.txt", "LPT9", "com3.kif"] {
            assert!(is_device_name(name), "{name}");
        }
    }

    #[test]
    fn other_paths_are_left_to_dunce() {
        assert_eq!(unc_without_verbatim(r"\\?\C:\kifu"), None);
        assert_eq!(unc_without_verbatim("/Users/me/kifu"), None);
        assert_eq!(
            plain_spelling(Path::new("/Users/me/kifu")),
            Path::new("/Users/me/kifu")
        );
    }
}

#[cfg(all(test, unix))]
mod resolved_spelling_tests {
    use super::*;

    #[test]
    fn a_path_reached_through_a_symlink_is_spelled_as_its_target() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-spelling-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("ws")).expect("作れない");
        std::os::unix::fs::symlink(tmp.join("ws"), tmp.join("link")).expect("張れない");

        assert_eq!(
            resolved_spelling(&tmp.join("link")).expect("解けない"),
            fs::canonicalize(tmp.join("ws")).expect("解けない")
        );
        assert!(resolved_spelling(&tmp.join("missing")).is_err());

        let _ = fs::remove_dir_all(&tmp);
    }
}

#[cfg(all(test, windows))]
mod on_windows {
    use super::*;
    use std::process::Command;

    #[test]
    fn a_subst_drive_is_spelled_as_the_folder_it_maps_on_windows() {
        let dir = std::env::temp_dir().join(format!("obs-shogi-subst-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("作れない");
        let letter = ('M'..='Z')
            .rev()
            .find(|l| !Path::new(&format!("{l}:\\")).exists())
            .expect("空いているドライブ文字が無い");
        let drive = format!("{letter}:");
        let mapped = Command::new("subst")
            .arg(&drive)
            .arg(&dir)
            .status()
            .expect("subst を起こせない");
        assert!(mapped.success(), "subst {drive} が失敗した");

        let through_drive = resolved_spelling(Path::new(&format!("{drive}\\")));
        let _ = Command::new("subst").arg(&drive).arg("/D").status();

        assert_eq!(
            through_drive.expect("解けない"),
            resolved_spelling(&dir).expect("解けない")
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
