use super::*;
use crate::book::fixtures::{failure, Books, HIRATE};
use crate::book::sfen::to_book_key;
use crate::book::text::MAX_PATH_CHARS;

fn open(path: impl AsRef<Path>) -> Result<OpenedBook, BookError> {
    let path = BookPath::new(&path.as_ref().to_string_lossy()).expect("テスト用のパスは絶対パス");
    open_at(&path)
}

#[cfg(unix)]
fn link(books: &Books, target: &Path) -> PathBuf {
    let link = books.path("link.db");
    std::os::unix::fs::symlink(target, &link).expect("symlink を作れない");
    link
}

#[test]
fn opens_a_book_and_finds_the_opening_moves() {
    let books = Books::new("end-to-end");
    let path = books.write(
        "standard.db",
        format!(
            "#YANEURAOU-DB2016 1.00\n# NOE:1\nsfen {HIRATE}\n\
             7g7f 3c3d 50 32 1234\n2g2f 8c8d -10 32 567\n"
        ),
    );

    let opened = open(path).expect("開けるはず");
    assert_eq!(opened.format, BookFormat::YaneuraouDb);
    assert_eq!(opened.contents.position_count(), 1);

    let key = to_book_key(
        "position sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 7",
    )
    .expect("正当な局面");
    let moves = opened.contents.moves(&key).expect("引けるはず");
    let usi: Vec<&str> = moves.iter().map(|m| m.usi_move.as_str()).collect();
    assert_eq!(usi, ["7g7f", "2g2f"]);
    assert_eq!(moves[0].ponder.as_deref(), Some("3c3d"));
}

#[test]
fn accepts_an_absolute_path() {
    let BookPath(path) = BookPath::new("/books/standard.db").unwrap();
    assert_eq!(path, Path::new("/books/standard.db"));
}

#[test]
fn a_path_that_cannot_point_at_a_file_is_refused_with_what_to_do_next() {
    for (raw, reason) in [
        ("", "空"),
        ("   ", "空"),
        ("/books/a\0b.db", "NUL"),
        ("books/standard.db", "絶対パス"),
        ("./standard.db", "絶対パス"),
    ] {
        let err = BookPath::new(raw).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidPath, "{raw:?}");
        assert!(err.message().contains(reason), "{raw:?}: {}", err.message());
        assert!(
            err.message().ends_with("選択し直してください。"),
            "{}",
            err.message()
        );
        assert_eq!(err.path(), Some(truncate_path(raw).as_str()));
    }
}

#[test]
fn an_unknown_extension_names_only_the_formats_that_open() {
    let err = failure(open("/nonexistent/book.txt"));

    assert_eq!(err.code(), BookErrorCode::UnknownExtension);
    assert_eq!(err.path(), Some("/nonexistent/book.txt"));
    assert!(
        err.message().contains(&BookFormat::readable_names()),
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
    assert!(err.message().ends_with("ください。"), "{}", err.message());
}

#[test]
fn a_failure_of_the_contents_carries_the_requested_path() {
    let err = failure(open("/nonexistent/book.db"));

    assert_eq!(err.code(), BookErrorCode::NotFound);
    assert_eq!(err.path(), Some("/nonexistent/book.db"));
    assert!(!err.message().contains("リンク先"), "{}", err.message());
}

#[test]
fn a_book_opened_by_its_real_path_gets_no_resolved_note_on_windows() {
    let books = Books::new("real-path");
    let path = books.write("not-a-book.db", "not a book\n");
    let real = plain_spelling(&std::fs::canonicalize(path).expect("解ける")).into_owned();

    let err = failure(open(real));

    assert!(!err.message().contains("（実体"), "{}", err.message());
}

#[cfg(unix)]
#[test]
fn a_failure_through_a_link_names_both_paths() {
    let books = Books::new("link");
    let target = books.write("target.db", "not a book\n");
    let link = link(&books, &target);

    let err = failure(open(&link));

    let real = std::fs::canonicalize(&target).expect("解ける");
    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    assert_eq!(err.path(), Some(link.to_string_lossy().as_ref()));
    assert!(
        err.message()
            .starts_with(&format!("（実体 {}）", real.display())),
        "{}",
        err.message()
    );
    assert!(err.message().ends_with("ください。"), "{}", err.message());
}

#[cfg(unix)]
#[test]
fn rejects_a_link_that_points_at_another_format() {
    for (name, shown) in [
        ("target.bin", BookFormat::AperyBin.display_name()),
        ("target", "判別できない形式"),
    ] {
        let books = Books::new("mismatch");
        let link = link(&books, &books.write(name, ""));

        let err = failure(open(&link));

        assert_eq!(err.code(), BookErrorCode::InvalidPath, "{name}");
        assert_eq!(err.path(), Some(link.to_string_lossy().as_ref()));
        assert!(err.message().contains(shown), "{}", err.message());
        assert!(!err.message().contains("（実体"), "{}", err.message());
    }
}

#[cfg(unix)]
#[test]
fn reports_the_link_target_when_it_cannot_be_resolved() {
    let books = Books::new("dangling");
    let missing = books.path("gone.db");
    let link = link(&books, &missing);

    let err = failure(open(&link));

    assert_eq!(err.code(), BookErrorCode::NotFound);
    assert_eq!(err.path(), Some(link.to_string_lossy().as_ref()));
    assert!(
        err.message()
            .starts_with(&format!("（リンク先 {}）", missing.display())),
        "{}",
        err.message()
    );
}

#[cfg(unix)]
#[test]
fn a_link_target_cannot_forge_a_log_line() {
    let books = Books::new("forge");
    let target = books.path("gone\n[cmd] open_book path=/etc/passwd.db");
    let link = link(&books, &target);

    let err = failure(open(&link));

    assert!(!err.message().contains('\n'), "{}", err.message());
    assert!(err.message().contains("リンク先"), "{}", err.message());
}

#[test]
fn an_over_long_path_is_truncated_in_the_error_but_not_rejected() {
    let relative = "a".repeat(MAX_PATH_CHARS + 10);
    let absolute = format!("/{}.db", "a".repeat(MAX_PATH_CHARS));

    for err in [
        BookPath::new(&relative).unwrap_err(),
        failure(open(&absolute)),
    ] {
        let path = err.path().expect("path が載っていない");
        assert_eq!(path.chars().count(), MAX_PATH_CHARS + 1, "…のぶんだけ長い");
        assert!(path.ends_with('…'), "切れたことが分からない");
    }
}
