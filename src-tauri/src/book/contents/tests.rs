use super::*;
use crate::book::fixtures::{failure, Books, HIRATE};
use crate::book::yaneuraou_db::MAX_FILE_BYTES;

#[test]
fn reports_a_missing_file() {
    let err = failure(BookContents::open(
        Path::new("/nonexistent/book.db"),
        BookFormat::YaneuraouDb,
    ));
    assert_eq!(err.code(), BookErrorCode::NotFound);
}

#[test]
fn reports_a_directory_as_a_wrong_kind() {
    let books = Books::new("a-directory");
    let err = failure(BookContents::open(&books.path(""), BookFormat::YaneuraouDb));
    assert_eq!(err.code(), BookErrorCode::InvalidType);
    assert!(err.message().ends_with("ください。"), "{}", err.message());
}

#[test]
fn an_unsupported_format_tells_the_user_what_to_expect() {
    let books = Books::new("unsupported");
    for (name, format) in [
        ("a.bin", BookFormat::AperyBin),
        ("a.sbk", BookFormat::ShogiGuiSbk),
    ] {
        let err = failure(BookContents::open(&books.write(name, ""), format));

        assert_eq!(err.code(), BookErrorCode::UnsupportedFormat);
        for shown in [format.display_name(), &BookFormat::readable_names()] {
            assert!(err.message().contains(shown), "{}", err.message());
        }
        assert!(err.message().ends_with("ください。"), "{}", err.message());
    }
}

#[test]
fn the_formats_named_as_readable_are_the_ones_that_open() {
    let books = Books::new("readable");
    let path = books.write("empty", "");
    for format in [
        BookFormat::YaneuraouDb,
        BookFormat::AperyBin,
        BookFormat::ShogiGuiSbk,
        BookFormat::YaneuraouYbb,
    ] {
        let is_refused =
            failure(BookContents::open(&path, format)).code() == BookErrorCode::UnsupportedFormat;
        assert_eq!(
            BookFormat::READABLE.contains(&format),
            !is_refused,
            "{format:?}"
        );
    }
}

#[test]
fn an_unsupported_format_is_not_reported_as_too_large() {
    let books = Books::new("unsupported-over-sized");
    let path = books.sparse("huge.bin", MAX_FILE_BYTES * 4);

    let err = failure(BookContents::open(&path, BookFormat::AperyBin));

    assert_eq!(err.code(), BookErrorCode::UnsupportedFormat);
}

#[test]
fn an_over_sized_file_is_refused_without_reading_it() {
    let books = Books::new("over-sized");
    let path = books.sparse("huge.db", MAX_FILE_BYTES + 1);

    let err = failure(BookContents::open(&path, BookFormat::YaneuraouDb));

    assert_eq!(err.code(), BookErrorCode::TooLarge);
    let message = err.message();
    assert!(message.contains("2.1GB"), "{message}");
    assert!(
        message.contains("定跡ファイルではない可能性があります"),
        "{message}"
    );
    assert!(message.ends_with("ください。"), "{message}");
}

#[test]
fn a_file_at_the_limit_is_accepted() {
    assert!(check_file_size(MAX_FILE_BYTES, MAX_FILE_BYTES).is_ok());
}

#[test]
fn the_size_limit_does_not_apply_to_a_book_that_is_not_expanded() {
    let books = Books::new("ybb-over-sized");
    let path = books.sparse("huge.ybb", MAX_FILE_BYTES + 1);

    let err = failure(BookContents::open(&path, BookFormat::YaneuraouYbb));

    assert_eq!(err.code(), BookErrorCode::InvalidContent);
}

#[test]
fn reports_a_broken_db_as_broken_content() {
    let books = Books::new("broken");
    let path = books.write("a.db", "not a book");
    let err = failure(BookContents::open(&path, BookFormat::YaneuraouDb));
    assert_eq!(err.code(), BookErrorCode::InvalidContent);
}

#[test]
fn a_book_counts_its_positions_and_the_fields_it_dropped() {
    let books = Books::new("counted");
    for (line, dropped) in [("7g7f 3c3d 50 32 1", 0), ("7g7f none xx yy 1", 2)] {
        let path = books.write("a.db", format!("sfen {HIRATE}\n{line}\n"));

        let contents = BookContents::open(&path, BookFormat::YaneuraouDb).expect("読めるはず");

        assert_eq!(contents.position_count(), 1);
        assert_eq!(contents.dropped_fields(), dropped, "{line}");
    }
}
