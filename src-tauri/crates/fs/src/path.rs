//! 名前とパスが使える形か。
//!
//! **どれも「どこが作業場所か」を知らずに答えられるものだけ。**
//! root の中かどうかは設定を読まないと決まらないので、そちらは上のスライスが持つ。

use std::borrow::Cow;
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::error::{FsError, FsErrorCode};

pub fn lowercase_extension(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|s| s.to_lowercase())
}

pub fn is_kifu_file(path: &Path) -> bool {
    matches!(
        lowercase_extension(path).as_deref(),
        Some("kif") | Some("ki2") | Some("jkf") | Some("csa")
    )
}

/// `path` へ書くと、棋譜のファイルへ書くことになるか。
///
/// symlink なら、リンク先の名前も棋譜であることを見る。保存はリンク先を書き換えるので
/// （`write::atomic_write`）、名前だけ見ると `a.kif → memo.txt` の保存が `memo.txt` を棋譜で上書きする。
/// 辿れないパス（まだ無い、リンク先が無い）は、`path` 自身へ書くので名前だけで決める
pub fn writes_into_kifu_file(path: &Path) -> bool {
    if !is_kifu_file(path) {
        return false;
    }
    match fs::canonicalize(path) {
        Ok(target) => is_kifu_file(&target),
        Err(_) => true,
    }
}

/// Windows が名前に使わせない文字。`/` と `\` は区切りとして別に断る
/// （https://learn.microsoft.com/windows/win32/fileio/naming-a-file）
const WINDOWS_RESERVED_CHARACTERS: [char; 7] = [':', '*', '?', '"', '<', '>', '|'];

/// OS が自分の帳簿として置く項目か。ツリーにも局面検索の索引にも、フォルダの監視にも入れない。
///
/// macOS の付随ファイル（`._a.kif`）は外付けのドライブや共有フォルダに棋譜と並んで作られ、
/// 拡張子だけを見ると棋譜に数えて、開くと読めない。ごみ箱とシステム用のフォルダは、
/// ドライブの直下をワークスペースにすると現れ、中の削除済みの棋譜が出る。
///
/// **名前で決めた一覧だけを除く。** ドットで始まる名前を全部除くと、利用者が自分で置いた
/// `.研究` のようなフォルダまで黙って消える
pub fn is_os_bookkeeping(name: &OsStr) -> bool {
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

/// 名前として使えるかを見て、**実際に使う形（前後の空白を落としたもの）を返す**。
///
/// 検証した文字列と、そのあとパスを組む文字列は同じものでなければならない。
/// 生の名前でパスを組むと、`"a "` のように検証は通るが OS 側で別の名前になる
/// （Windows は末尾の空白と `.` を落とす）ものが素通りする。
///
/// `message` は開発者向けのログ。利用者に見せる文は code から引く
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
    // **成分がちょうど1つかを `Path` に判定させる。** 区切り文字を列挙すると、
    // プラットフォームの規則をここへ写すことになる。Windows の `C:x` は `\\` を
    // 含まないが prefix を持つので、`parent.join("C:x")` は `parent` を捨てて
    // `C:x`（ドライブ相対パス）になる。列挙で弾いていると、
    // 「行き先は `parent.join(name)` なので親の外へ出ない」が成り立たない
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

    // 区切り文字も明示的に弾く。`\` は Unix では区切りでないので上の判定を通るが、
    // その名前のフォルダを Windows で開くと区切りとして解釈される
    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err(FsError::new(
            FsErrorCode::InvalidNameSeparator,
            "name contains a path separator",
        ));
    }
    // null byte は OS によっては別のパスに化けるので拒否
    if trimmed.contains('\0') {
        return Err(FsError::new(
            FsErrorCode::InvalidNameControl,
            "name contains a NUL byte",
        ));
    }
    Ok(trimmed.to_string())
}

/// 利用者がこれから付ける名前（作成・改名・取り込み・AI ライブラリのフォルダの作成）として使えるかを見る。
/// [`validate_basename`] に、Windows で名前に使えない文字の規則を足したもの。
///
/// **どの OS でも断る。** Windows では `:` が代替データストリームの区切りになり、`10:30 対局.kif` は
/// 0 バイトのファイル `10` の別のデータ領域に書かれて、ツリーから消える。ほかの OS で付けた名前も、
/// 同期やコピーで Windows に渡ると開けない。
///
/// 既にある棋譜を書き直す保存には掛けない。ほかの OS で前から持っている名前の棋譜が保存できなくなる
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

/// `target` が `root` と同じか、その配下にあるか。
///
/// 両方 canonicalize 済みであることを前提にする。`Path::starts_with` は
/// 成分単位で見るので `/root2` は `/root` 配下と判定されない
pub fn is_under(root: &Path, target: &Path) -> bool {
    target.starts_with(root)
}

/// 存在しないパスでも比べられる形にして返す。
///
/// **ENOENT を `not_found` のまま通し、必ず `path` を載せる。**
/// `invalid_path` に丸めると、画面には「その場所は扱えません」とだけ出て
/// どのフォルダの話か分からず、tier が `danger` なので「再読み込み」の導線も消える
/// （ワークスペースを Finder で消したときに一番よく踏む）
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

/// 解決済みのパスを、webview へ渡す綴りにする。
///
/// Windows の `fs::canonicalize` は `\\?\C:\kifu` を返すが、ダイアログで選んだ root は
/// `C:\kifu` のまま。webview は開いている棋譜が root の内側かを文字列で見るので
/// （`isSameOrDescendantPath`）、`\\?\` を残すと root の中の棋譜が外にあると判定され、
/// 開いた直後に閉じられる。
///
/// **比べる側には使わない。** `fs::canonicalize` の結果どうしは `\\?\` を持ったまま
/// 比べる。片方だけこれを通すと `Path::starts_with` が接頭辞の違いで偽になる。
///
/// ネットワーク共有の `\\?\UNC\server\share\…` は `\\server\share\…` にする（`dunce` は外さない）。
/// 外すと別の場所を指しうるパス（終端を含めて260文字に収まらない、末尾が `.` か空白の成分、予約名の成分）は残る。
/// 解決で root が別の場所へ移るもの（symlink、割り当てたドライブ）も文字列の差は埋まらない。
pub fn plain_spelling(canonical: &Path) -> Cow<'_, Path> {
    let simplified = dunce::simplified(canonical);
    match simplified.to_str().and_then(unc_without_verbatim) {
        Some(plain) => Cow::Owned(PathBuf::from(plain)),
        None => Cow::Borrowed(simplified),
    }
}

/// `\\?\UNC\server\share\…` を `\\server\share\…` にする。外すと別の場所を指しうるなら `None`。
///
/// `\\?\` の付いたパスは、成分を OS に解釈させずにそのまま使う。外すと、末尾の `.` と空白は
/// 落とされ、`CON` などの予約名は装置を指し、終端の NUL を含めて `MAX_PATH`（260）に収まらないと
/// Win32 の関数に直に渡したとき届かない（監視の notify はルートを `CreateFileW` へそのまま渡す）。
/// 文字列で判定するので、どの OS でもテストできる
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

/// Windows の予約された装置名か（`con`、`nul.kif`、`COM1.txt` など。拡張子を付けても装置を指す）
/// （https://learn.microsoft.com/windows/win32/fileio/naming-a-file）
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

/// 在るパスを解き、webview へ渡す形の文字列にする。ツリー・局面検索の走査・フォルダの監視は、
/// ルートをこの形にしてから歩く。
///
/// 設定のルートも読むときにこれを通す（`settings::app`）。webview は開いた棋譜がルートの内側かを文字列で
/// 見るので、選んだときの文字列（subst のドライブ `S:\`、symlink の `/var`）のまま持つと、
/// 歩いた結果（`C:\ws`、`/private/var`）が全部外にあると判定され、棋譜を1つも開けない
pub fn resolved_spelling(path: &Path) -> std::io::Result<PathBuf> {
    Ok(plain_spelling(&fs::canonicalize(path)?).into_owned())
}

/// `dest` が `src` 自身か、その配下か。
///
/// ディレクトリを自分の中へ動かすのは `fs::rename` が `EINVAL` で落とす。
/// そのまま返すと `io` に丸まり、tier が `warning` なので「再読み込み」が出る。
/// 何度読み直しても同じなので、押しても直らない導線を出すことになる。
///
/// **字面で比べない。** `ws/current -> ws/2026` を行き先に選ぶと、
/// `starts_with` は偽になるのに `rename` は EINVAL で落ちる。ツリーは
/// root の中で閉じた symlink を普通のフォルダとして出すので、そこへ
/// ドロップするのは踏める操作
pub fn is_move_into_itself(src: &Path, dest: &Path) -> Result<bool, FsError> {
    Ok(is_under(
        &canonicalize_for_compare(src)?,
        &canonicalize_for_compare(dest)?,
    ))
}

/// 改名で棋譜の拡張子が変わらないことを検査する。大文字と小文字の違いは変更に数えない。
///
/// 本文は拡張子の形式で書かれている。KIF、KI2、CSA へ変えると次に開いたときに0手の棋譜として
/// 読まれ、次の保存でディスクの棋譜が空になる。JKF へ変えると開けなくなる。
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

/// `path` に何も無ければ通す。あれば `AlreadyExists` を返し、`existing_path` に衝突した相手を載せる。
// TODO(#215): dest が src と同じ実体かを見ていない。APFS では大文字小文字だけを
// 変える改名が、自分自身を衝突相手として弾かれる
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
        // 形式は変わらない。`lowercase_extension` は小文字へ揃える
        assert!(same("/r/a.KIF", "/r/a.kif").is_ok());

        let refused = same("/r/a.kif", "/r/a.csa").unwrap_err();
        assert!(matches!(refused.code, FsErrorCode::ExtensionChanged));
        assert_eq!(refused.path.as_deref(), Some("/r/a.csa"));
    }

    #[test]
    fn returns_the_name_that_will_be_used() {
        // 前後の空白を落とした形を返す。呼び出し元はこれでパスを組む。
        // 生の名前で組むと、Windows が末尾の空白と `.` を落とすため、
        // 検証した文字列と実際にできるファイルが別のものになる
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

    /// 名前の前方一致で見ると `/root2` が `/root` 配下になる。
    /// `Path::starts_with` は成分単位なのでそうならない、を固定する
    #[test]
    fn treats_the_root_as_a_boundary_of_path_segments() {
        let root = Path::new("/root");

        assert!(is_under(root, Path::new("/root")));
        assert!(is_under(root, Path::new("/root/a/b.kif")));
        assert!(!is_under(root, Path::new("/root2/a.kif")));
        assert!(!is_under(root, Path::new("/etc/passwd")));
        assert!(!is_under(root, Path::new("/")));
    }

    /// ディレクトリを自分の中へ動かす形。`/root/a` と `/root/ab` を
    /// 取り違えないことも一緒に固定する。
    ///
    /// 判定そのものは `is_under` で、`is_move_into_itself` はその手前で
    /// 両側を canonicalize する（symlink を挟んだ行き先を字面で見逃さないため）。
    /// 実体を作らずに済むのは `is_under` の側なので、ここはそちらを見る
    #[test]
    fn rejects_moving_a_directory_into_itself() {
        let src = Path::new("/root/a");

        assert!(is_under(src, Path::new("/root/a")));
        assert!(is_under(src, Path::new("/root/a/b/a")));
        assert!(!is_under(src, Path::new("/root/ab/a")));
        assert!(!is_under(src, Path::new("/root/b/a")));
    }

    /// リンクの名前が棋譜でも、リンク先が棋譜でなければ、棋譜を書き込む先として認めない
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
        // symlink を張れない環境（Windows の既定）でも、普通のパスは名前で決まる
        assert!(writes_into_kifu_file(&tmp.join("new.kif")));
        assert!(!writes_into_kifu_file(&tmp.join("memo.txt")));

        let _ = fs::remove_dir_all(&tmp);
    }

    /// symlink を挟んだ行き先。字面の `starts_with` では見逃す
    #[test]
    fn resolves_symlinks_before_deciding_a_move_into_itself() {
        let tmp = std::env::temp_dir().join(format!("obs-shogi-mv-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("a/b")).expect("作れない");

        #[cfg(unix)]
        std::os::unix::fs::symlink(tmp.join("a"), tmp.join("link")).expect("張れない");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(tmp.join("a"), tmp.join("link")).expect("張れない");

        // `a` を `link/x`（＝`a/x`）へ動かすのは自分の中への移動
        let src = tmp.join("a");
        let dest = tmp.join("link").join("x");
        assert!(!is_under(&src, &dest), "字面では見逃す形であること");
        assert!(is_move_into_itself(&src, &dest).expect("判定できない"));

        let outside = tmp.join("c");
        assert!(!is_move_into_itself(&src, &outside).expect("判定できない"));

        let _ = fs::remove_dir_all(&tmp);
    }

    /// 新しく付ける名前では、Windows で名前に使えない文字と制御文字を、どの OS でも断る。和文や記号の多くは通す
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
        // 既にある棋譜の保存が通る `validate_basename` は、前から持っている名前を断らない
        assert_eq!(
            validate_basename("10:30 対局.kif").map_err(|e| format!("{:?}", e.code)),
            Ok("10:30 対局.kif".to_string())
        );
    }

    /// OS の帳簿は名前の一覧で除き、利用者がドットで始めた名前は残す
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
        // `Path` は末尾の `/` を成分に数えないので、成分の判定だけでは通る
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

    /// 衝突した相手のパスを `existing_path` に載せる。対話はそれを見せて上書きかを聞く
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

    /// 無いパスは `not_found` のまま、どのパスの話かを載せて返す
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

    /// 在るパスは symlink まで解く。親だけを解いて名前を足すと、
    /// symlink そのものを渡されたときに行き先が分からない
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

    /// ネットワーク共有は `\\server\share` の形で持つ。`\\?\UNC\` のまま設定に残ると、
    /// 設定の画面とパスのコピーにその形が出る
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

    /// 外すと別の場所を指すパスは外さない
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
        // `\\nas\kifu\` は11文字。終端の NUL を足して 260 に収まる 259 文字までを外す
        let fits = format!(r"\\?\UNC\nas\kifu\{}", "a".repeat(248));
        assert_eq!(unc_without_verbatim(&fits).map(|p| p.len()), Some(259));
        let too_long = format!(r"\\?\UNC\nas\kifu\{}", "a".repeat(249));
        assert_eq!(unc_without_verbatim(&too_long), None);
    }

    /// 装置名に似ているだけの名前は通す
    #[test]
    fn names_that_only_look_like_devices_are_not_devices() {
        for name in ["CONSOLE", "COM10", "COM0", "nulls.kif", "LPT"] {
            assert!(!is_device_name(name), "{name}");
        }
        for name in ["con", "Aux.txt", "LPT9", "com3.kif"] {
            assert!(is_device_name(name), "{name}");
        }
    }

    /// ドライブのパスと Unix のパスは、この判定で変えない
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

    /// ルートを symlink 越しに選んでも、歩いた先と同じパスに揃う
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

    /// subst のドライブは、割り当てたフォルダのパスに解ける。`S:\` のまま返すと、その下を
    /// 歩いた `C:\ws\…` がルートの外と判定され、棋譜を1つも開けない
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
