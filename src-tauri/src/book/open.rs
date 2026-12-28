//! 定跡を開く前のパスの検査。検査の順序と、シンボリックリンクの解決を隠蔽する。

use crate::book::error::{truncate_path, BookError, BookErrorCode};
use crate::book::formats::{open_reader, readable_format_names};
use crate::book::reader::OpenedBook;
use crate::book::types::BookFormat;
use ::fs::path::plain_spelling;
use std::path::{Path, PathBuf};

/// 定跡を開く。ファイルを同期で読み取るので、非同期の処理からは `spawn_blocking` の中で呼び出す。
///
/// # エラー
///
/// 失敗の `path` は、`path` に指定したパスである。シンボリックリンクを解決したパスが異なる場合は、
/// `message` に含める。
///
/// - `UnknownExtension`: 拡張子から形式を判定できない。ファイルの有無より先に判定する
/// - `InvalidPath`: シンボリックリンクの解決の前と後で、形式が異なる
/// - その他の種類は、[`open_reader`] の失敗と同じである
pub(crate) fn open_at(path: &ValidatedBookPath) -> Result<OpenedBook, BookError> {
    let path = path.as_path();
    let (canonical, format) = resolve_book_path(path)?;

    open_reader(&canonical, format).map_err(|err| requested_error(err, path, &canonical))
}

fn resolve_book_path(path: &Path) -> Result<(PathBuf, BookFormat), BookError> {
    let requested = BookFormat::from_path(path).ok_or_else(|| unknown_extension(path))?;

    let canonical = std::fs::canonicalize(path)
        // Windows の `std::fs::canonicalize` は、`\\?\` で開始するパスを返す。
        .map(|canonical| plain_spelling(&canonical).into_owned())
        .map_err(|e| {
            let err = BookError::from_io(e, path.to_string_lossy());
            match std::fs::read_link(path) {
                Ok(target) => annotate(err, "リンク先", &target),
                Err(_) => err,
            }
        })?;

    let resolved = BookFormat::from_path(&canonical);
    if resolved != Some(requested) {
        let resolved_name = resolved.map_or("判別できない形式", BookFormat::display_name);
        return Err(BookError::new(
            BookErrorCode::InvalidPath,
            format!(
                "リンク先 {} の形式が指定と違う（指定 {} / 実体 {}）。{PATH_RECOVERY}",
                truncate_path(&canonical.to_string_lossy()),
                requested.display_name(),
                resolved_name
            ),
        )
        .with_path(path.to_string_lossy()));
    }

    Ok((canonical, requested))
}

fn unknown_extension(path: &Path) -> BookError {
    BookError::new(
        BookErrorCode::UnknownExtension,
        format!(
            "拡張子から定跡の形式を判別できない。{}を選択し直すこと",
            readable_format_names()
        ),
    )
    .with_path(path.to_string_lossy())
}

fn requested_error(err: BookError, requested: &Path, canonical: &Path) -> BookError {
    let err = if requested == canonical {
        err
    } else {
        annotate(err, "実体", canonical)
    };

    err.with_path(requested.to_string_lossy())
}

fn annotate(err: BookError, label: &str, path: &Path) -> BookError {
    let annotated = BookError::new(
        err.code(),
        format!(
            "（{label} {}）{}",
            truncate_path(&path.to_string_lossy()),
            err.message()
        ),
    );
    match err.path() {
        Some(path) => annotated.with_path(path),
        None => annotated,
    }
}

mod validated {
    use super::{BookError, BookErrorCode};
    use std::path::{Path, PathBuf};

    pub(super) const PATH_RECOVERY: &str = "定跡ファイルを選択し直すこと";

    /// [`validate_book_path`] の検査に合格したパス。空ではなく、NUL を含まない絶対パスである。
    ///
    /// ファイルの有無と、パスの長さは検査していない。
    #[derive(Debug)]
    pub(crate) struct ValidatedBookPath(PathBuf);

    impl ValidatedBookPath {
        pub(super) fn as_path(&self) -> &Path {
            &self.0
        }
    }

    /// 定跡のパスの形式を検査する。ファイルシステムにはアクセスしない。
    ///
    /// ワークスペースの中のパスかどうかは検査しない。定跡は任意のフォルダに配置できるためである。
    ///
    /// # エラー
    ///
    /// 空のパス、NUL を含むパス、相対パスは `InvalidPath` を返す。
    pub(crate) fn validate_book_path(raw: &str) -> Result<ValidatedBookPath, BookError> {
        let invalid = |reason: &str| {
            BookError::new(
                BookErrorCode::InvalidPath,
                format!("{reason}。{PATH_RECOVERY}"),
            )
            .with_path(raw)
        };

        if raw.trim().is_empty() {
            return Err(invalid("定跡のパスが空"));
        }

        if raw.contains('\0') {
            return Err(invalid("定跡のパスに NUL が含まれている"));
        }

        let path = PathBuf::from(raw);
        if !path.is_absolute() {
            return Err(invalid("定跡のパスは絶対パスで渡すこと"));
        }

        Ok(ValidatedBookPath(path))
    }
}

use validated::PATH_RECOVERY;
pub(crate) use validated::{validate_book_path, ValidatedBookPath};

#[cfg(test)]
mod tests {

    #[cfg(unix)]
    #[test]
    fn a_failure_from_open_at_still_ends_with_an_action() {
        let dir = test_support::dir::temp_dir("book-open-at-ends");

        let target = dir.join("target.db");
        let link = dir.join("link.db");
        std::fs::write(&target, b"not a book\n").expect("テスト用のファイル");
        std::os::unix::fs::symlink(&target, &link).expect("symlink を作れない");

        let validated = validate_book_path(&link.to_string_lossy()).expect("形は成立しているはず");
        let Err(err) = open_at(&validated) else {
            panic!("定跡でない中身なのに開けてしまった");
        };

        assert!(
            err.message().starts_with("（実体"),
            "注記の分岐を通っていない: {}",
            err.message()
        );
        assert!(
            err.message().ends_with("こと"),
            "注記が後置されている: {}",
            err.message()
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
    use super::*;
    use crate::book::error::MAX_PATH_CHARS;

    #[test]
    fn opens_a_book_and_finds_the_opening_moves() {
        use crate::book::sfen::key::to_book_key;

        let dir = test_support::dir::temp_dir("book-end-to-end");
        let file = dir.join("standard.db");
        std::fs::write(
            &file,
            "#YANEURAOU-DB2016 1.00\n\
             # NOE:1\n\
             sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n\
             7g7f 3c3d 50 32 1234\n\
             2g2f 8c8d -10 32 567\n",
        )
        .expect("テスト用のファイルを書けない");

        let result = open_at(&validated(&file));
        let _ = std::fs::remove_dir_all(&dir);

        let opened = result.expect("開けるはず");
        assert_eq!(opened.format, BookFormat::YaneuraouDb);
        assert_eq!(opened.position_count, Some(1));

        let key = to_book_key(
            "position sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 7",
        )
        .expect("正当な局面");
        let moves = opened.reader.lookup(&key).expect("引けるはず");

        let usi: Vec<&str> = moves.iter().map(|m| m.usi_move.as_str()).collect();
        assert_eq!(usi, ["7g7f", "2g2f"]);
        assert_eq!(moves[0].ponder.as_deref(), Some("3c3d"));
    }

    fn validated(path: &Path) -> ValidatedBookPath {
        validate_book_path(&path.to_string_lossy()).expect("テスト用のパスは絶対パス")
    }

    #[test]
    fn a_book_opened_by_its_real_path_gets_no_resolved_note_on_windows() {
        let made = test_support::dir::temp_dir("book-real-path");
        let dir = plain_spelling(&std::fs::canonicalize(&made).expect("解ける")).into_owned();
        let book = dir.join("not-a-book.db");
        std::fs::write(&book, b"not a book\n").expect("テスト用のファイルを作れない");

        let Err(err) = open_at(&validated(&book)) else {
            panic!("定跡でない中身なのに開けてしまった");
        };
        let _ = std::fs::remove_dir_all(&made);

        assert!(!err.message().contains("（実体"), "{}", err.message());
    }

    #[cfg(unix)]
    fn linked(name: &str, target_ext: &str, link_ext: &str) -> (PathBuf, PathBuf, PathBuf) {
        let dir = test_support::dir::temp_dir(&format!("book-{name}"));

        let target = dir.join(format!("target{target_ext}"));
        let link = dir.join(format!("link{link_ext}"));
        std::fs::write(&target, b"").expect("テスト用のファイルを作れない");
        std::os::unix::fs::symlink(&target, &link).expect("symlink を作れない");

        (dir, target, link)
    }

    #[test]
    #[cfg(unix)]
    fn rejects_a_link_that_points_at_another_format() {
        let (dir, _target, link) = linked("mismatch", ".bin", ".db");
        let result = open_at(&validated(&link)).err().map(|err| err.code());
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(result, Some(BookErrorCode::InvalidPath));
    }

    #[test]
    fn an_unknown_extension_names_only_the_formats_that_open() {
        let Err(err) = open_at(&validated(Path::new("/nonexistent/book.txt"))) else {
            panic!("拡張子の分からないファイルを開けてしまった");
        };

        assert_eq!(err.code(), BookErrorCode::UnknownExtension);
        assert_eq!(err.path(), Some("/nonexistent/book.txt"));
        assert!(
            err.message().contains(&readable_format_names()),
            "{}",
            err.message()
        );
        for unreadable in [BookFormat::AperyBin, BookFormat::ShogiGuiSbk] {
            assert!(
                !err.message().contains(unreadable.display_name()),
                "まだ開けない {unreadable:?} を勧めている: {}",
                err.message()
            );
        }
    }

    #[test]
    #[cfg(unix)]
    fn rejects_a_link_whose_target_extension_is_unknown() {
        let (dir, _target, link) = linked("unknown", "", ".db");
        let result = open_at(&validated(&link)).err().map(|err| err.code());
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(result, Some(BookErrorCode::InvalidPath));
    }

    #[test]
    #[cfg(unix)]
    fn a_link_to_the_same_format_passes_the_format_check() {
        let (dir, _target, link) = linked("same", ".db", ".db");
        let result = open_at(&validated(&link)).err().map(|err| err.code());
        let _ = std::fs::remove_dir_all(&dir);

        assert_ne!(result, Some(BookErrorCode::InvalidPath));
    }

    #[test]
    #[cfg(unix)]
    fn errors_report_the_requested_spelling_not_the_resolved_one() {
        let (dir, target, link) = linked("path", ".db", ".db");
        let mismatch = linked("path-mismatch", ".bin", ".db");

        let from_reader = open_at(&validated(&link))
            .err()
            .and_then(|err| err.path().map(str::to_owned));
        let from_mismatch = open_at(&validated(&mismatch.2))
            .err()
            .and_then(|err| err.path().map(str::to_owned));

        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&mismatch.0);

        assert_eq!(
            from_reader.as_deref(),
            Some(link.to_string_lossy().as_ref())
        );
        assert_ne!(
            from_reader.as_deref(),
            Some(target.to_string_lossy().as_ref())
        );
        assert_eq!(
            from_mismatch.as_deref(),
            Some(mismatch.2.to_string_lossy().as_ref())
        );
    }

    fn some_error() -> BookError {
        BookError::new(BookErrorCode::NotFound, "定跡ファイルが見つからない")
    }

    #[test]
    fn adds_the_resolved_path_when_it_differs_from_the_requested_one() {
        let err = requested_error(
            some_error(),
            &PathBuf::from("/books/link.db"),
            &PathBuf::from("/vol/ext/target.db"),
        );

        assert!(
            err.message().contains("/vol/ext/target.db"),
            "message={}",
            err.message()
        );
        assert_eq!(err.path(), Some("/books/link.db"));
    }

    #[test]
    fn does_not_repeat_the_path_when_the_request_is_already_resolved() {
        let path = PathBuf::from("/books/a.db");
        let err = requested_error(some_error(), &path, &path);

        assert_eq!(err.message(), some_error().message());
        assert_eq!(err.path(), Some("/books/a.db"));
    }

    #[test]
    #[cfg(unix)]
    fn reports_the_link_target_when_it_cannot_be_resolved() {
        let dir = test_support::dir::temp_dir("book-dangling");

        let missing = dir.join("gone.db");
        let link = dir.join("link.db");
        std::os::unix::fs::symlink(&missing, &link).expect("symlink を作れない");

        let err = open_at(&validated(&link)).err();
        let _ = std::fs::remove_dir_all(&dir);

        let err = err.expect("リンク先が無いので必ず失敗する");
        assert_eq!(err.code(), BookErrorCode::NotFound);
        assert!(
            err.message().contains(missing.to_string_lossy().as_ref()),
            "message={}",
            err.message()
        );
        assert_eq!(err.path(), Some(link.to_string_lossy().as_ref()));
    }

    #[test]
    fn accepts_an_absolute_path() {
        let path = validate_book_path("/books/standard.db").unwrap();
        assert_eq!(path.as_path(), Path::new("/books/standard.db"));
    }

    #[test]
    fn rejects_a_path_that_cannot_point_at_a_file() {
        for raw in ["", "   ", "books/standard.db", "./standard.db"] {
            let err = validate_book_path(raw).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidPath, "raw={raw:?}");
        }
    }

    #[test]
    fn rejects_a_path_with_a_nul_byte() {
        let err = validate_book_path("/books/a\0b.db").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidPath);
        assert!(err.message().contains("NUL"), "message={}", err.message());
    }

    #[test]
    fn the_error_carries_the_spelling_the_caller_passed() {
        let err = validate_book_path("books/standard.db").unwrap_err();
        assert_eq!(err.path(), Some("books/standard.db"));
    }

    #[test]
    fn control_characters_cannot_forge_a_log_line() {
        let forged = "/books/a.db\n[cmd] open_book path=/etc/passwd";
        assert!(
            validate_book_path(forged).is_ok(),
            "改行入りのパスは形の検査では弾かれない。だから載せる側で潰す"
        );

        let rendered = crate::book::error::truncate_path(forged);
        assert!(!rendered.contains('\n'), "rendered={rendered}");
        assert!(
            rendered.contains("[cmd] open_book path=/etc/passwd"),
            "中身まで消す必要は無い: {rendered}"
        );
    }

    #[test]
    #[cfg(unix)]
    fn a_link_target_cannot_forge_a_log_line() {
        let dir = test_support::dir::temp_dir("book-forge");
        std::fs::create_dir_all(&dir).expect("テスト用のディレクトリを作れない");
        let link = dir.join("link.db");
        let target = dir.join("gone\n[cmd] open_book path=/etc/passwd.db");
        std::os::unix::fs::symlink(&target, &link).expect("symlink を作れない");

        let message = open_at(&validated(&link))
            .err()
            .map(|err| err.message().to_owned());

        let _ = std::fs::remove_dir_all(&dir);

        let message = message.expect("解決できない symlink は失敗するはず");
        assert!(
            !message.contains('\n'),
            "リンク先の改行が message へ素通りしている: {message}"
        );
        assert!(
            message.contains("リンク先"),
            "リンク先の注記そのものが消えている: {message}"
        );
    }

    #[test]
    fn a_rejected_path_tells_the_user_what_to_do_next() {
        for raw in ["", "   ", "books/standard.db"] {
            let err = validate_book_path(raw).unwrap_err();
            assert!(
                err.message().contains("選択し直すこと"),
                "raw={raw:?} message={}",
                err.message()
            );
        }
    }

    #[test]
    fn an_over_long_path_is_truncated_in_the_error_but_not_rejected() {
        let long = format!("/{}", "a".repeat(MAX_PATH_CHARS));
        assert!(
            validate_book_path(&long).is_ok(),
            "長さだけを理由に弾いている"
        );

        let relative = "a".repeat(MAX_PATH_CHARS + 10);
        let err = validate_book_path(&relative).unwrap_err();
        assert_truncated_path(&err);
    }

    #[test]
    fn an_over_long_path_that_passes_validation_is_truncated_downstream() {
        let long = format!("/{}.db", "a".repeat(MAX_PATH_CHARS));
        let err = open_at(&validated(Path::new(&long)))
            .err()
            .expect("開けるはずがない");

        assert_truncated_path(&err);
    }

    fn assert_truncated_path(err: &BookError) {
        let path = err.path().expect("path が載っていない");
        assert_eq!(path.chars().count(), MAX_PATH_CHARS + 1, "…のぶんだけ長い");
        assert!(path.ends_with('…'), "切れたことが分からない");
    }
}
