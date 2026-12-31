//! 棋譜のファイルの読み取りと作成。文字コードの判定を隠蔽する。

use std::fs;
use std::io::{self, Write};
use std::path::Path;

use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::ensure_not_exists;
use ::fs::write::atomic_write;

/// 棋譜のファイルの文字コードを判定して、内容を文字列で返す。先頭の BOM は除去する。
///
/// 判定には、索引を作成する処理と同じ `oxshogi::decode_record_bytes` を使用する。
///
/// # エラー
///
/// ファイルを読み取れない場合は、OS のエラーに対応する種類を返す。どの文字コードでもデコードできない場合は、
/// 置換文字を含む文字列を返さないで、`KifuParseFailed` を返す。
pub fn read_text(path: &Path) -> Result<String, FsError> {
    let bytes = fs::read(path)?;
    let decoded = oxshogi::decode_record_bytes(&bytes).ok_or_else(|| {
        FsError::new(
            FsErrorCode::KifuParseFailed,
            "no candidate encoding decodes this file without errors",
        )
        .with_path(path.to_string_lossy())
    })?;
    Ok(decoded.text)
}

/// `path` の棋譜の内容を `text` に置き換える。書き込みの方法と失敗は `atomic_write` と同じである。
///
/// # エラー
///
/// `atomic_write` のエラーに加えて、`path` が読み取り専用の場合と、書き込みの権限がない場合は
/// `PermissionDenied` を返す。内容と権限は変更しない。
pub fn overwrite(path: &Path, text: &str) -> io::Result<()> {
    // `rename` は、変更後の名前のファイルが読み取り専用でも成功する。必要な権限は、フォルダの権限である
    // （<https://pubs.opengroup.org/onlinepubs/9799919799/functions/rename.html>）。
    let opened = fs::OpenOptions::new().write(true).open(path).map(drop);
    match opened {
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied => Err(e),
        _ => atomic_write(path, text.as_bytes()),
    }
}

/// `path` に新しいファイルを作成して、`text` を書き込む。存在するファイルは変更しない。
///
/// # エラー
///
/// 同じ名前の項目がある場合は `AlreadyExists` を返す。`existing_path` は `path` になる。
/// リンク先がないシンボリックリンクの場合と、検査の直後に他の処理が作成した場合は、
/// `existing_path` が `None` になる。書き込みに失敗した場合は、途中まで書き込んだファイルが残る。
pub fn create_new(path: &Path, text: &str) -> Result<(), FsError> {
    ensure_not_exists(path)?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    Ok(file.write_all(text.as_bytes())?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opening_a_kifu_never_returns_mojibake() {
        use encoding_rs::{EUC_JP, UTF_8};

        let dir = std::env::temp_dir().join(format!("obs-shogi-read-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("作業場所");

        let kifu = "V2.2\nN+山田太郎\nPI\n+\n+7776FU\n%TORYO\n";

        for enc in [UTF_8, EUC_JP] {
            let path = dir.join(format!("{}.csa", enc.name()));
            fs::write(&path, enc.encode(kifu).0.as_ref()).expect("書き出し");

            let text = read_text(&path)
                .unwrap_or_else(|e| panic!("{}: 読めない: {}", enc.name(), e.message));
            assert_eq!(text, kifu, "{} の棋譜が化けた", enc.name());
        }

        let broken = dir.join("broken.csa");
        fs::write(&broken, [0x81u8, 0xFF, 0xFE, 0x81, 0xFF]).expect("書き出し");
        let err = read_text(&broken).expect_err("化けた文字列を返した");
        assert!(
            matches!(err.code, FsErrorCode::KifuParseFailed),
            "読めなかった理由が違う: {:?}",
            err.code
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_second_bom_is_not_left_at_the_head() {
        let dir = test_support::dir::temp_dir("double-bom");
        let path = dir.join("a.csa");
        let kifu = "V2.2\nPI\n+\n+7776FU\n";
        let mut bytes = b"\xEF\xBB\xBF\xEF\xBB\xBF".to_vec();
        bytes.extend_from_slice(kifu.as_bytes());
        fs::write(&path, bytes).expect("書けない");

        assert_eq!(read_text(&path).expect("読めること"), kifu);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_unreadable_kifu_is_named_in_the_error() {
        let dir = test_support::dir::temp_dir("unreadable");
        let path = dir.join("broken.csa");
        fs::write(&path, [0x81u8, 0xFF, 0xFE, 0x81, 0xFF]).expect("書けない");

        let err = read_text(&path).expect_err("化けた文字列を返した");
        assert_eq!(err.path, Some(path.to_string_lossy().to_string()));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_new_file_gets_the_content_and_an_existing_one_is_left_alone() {
        let dir = test_support::dir::temp_dir("write-new");
        let path = dir.join("a.kif");

        create_new(&path, "本文").expect("書けること");
        assert_eq!(fs::read_to_string(&path).expect("読めること"), "本文");

        let err = create_new(&path, "上書き").expect_err("在るファイルに書いた");
        assert!(
            matches!(err.code, FsErrorCode::AlreadyExists),
            "{:?}",
            err.code
        );
        assert_eq!(err.existing_path, Some(path.to_string_lossy().to_string()));
        assert_eq!(fs::read_to_string(&path).expect("読めること"), "本文");

        fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_nothing_is_not_followed() {
        let dir = test_support::dir::temp_dir("dangling-link");
        let link = dir.join("link.kif");
        std::os::unix::fs::symlink(dir.join("elsewhere.kif"), &link).expect("リンクを作れない");

        let err = create_new(&link, "本文").expect_err("リンク先に書いた");

        assert!(matches!(err.code, FsErrorCode::AlreadyExists), "{err:?}");
        assert!(!dir.join("elsewhere.kif").exists());
        fs::remove_dir_all(&dir).ok();
    }
}
