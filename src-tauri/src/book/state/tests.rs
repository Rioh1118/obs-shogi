use std::path::Path;

use super::*;
use crate::book::fixtures::{failure, ybb, Books, HIRATE_PACKED, M_7G7F};
use crate::book::types::BookFormat;

fn opened(books: &Books, name: &str) -> OpenedBook {
    let path = books.write(name, "sfen 4k4/9/9/9/9/9/9/9/4K4 b - 1\n5i5h xx yy\n");
    contents_of(&path, BookFormat::YaneuraouDb)
}

fn contents_of(path: &Path, format: BookFormat) -> OpenedBook {
    OpenedBook {
        path: path.to_path_buf(),
        format,
        contents: BookContents::open(path, format).expect("開けるはず"),
    }
}

#[test]
fn register_fills_the_info_from_the_opened_book() {
    let books = Books::new("state-info");
    let info = BookState::new().register(opened(&books, "a.db"));

    assert_eq!(info.handle, 1);
    assert_eq!(info.path, books.path("a.db").to_string_lossy());
    assert_eq!(info.format, BookFormat::YaneuraouDb);
    assert_eq!(info.position_count, Some(1));
    assert_eq!(info.dropped_fields, Some(1));
}

#[test]
fn a_handle_is_never_used_twice() {
    let books = Books::new("state-handles");
    let state = BookState::new();
    let first = state.register(opened(&books, "a.db")).handle;
    let same_path = state.register(opened(&books, "a.db")).handle;
    drop(state.close(same_path).unwrap());
    let after_closing = state.register(opened(&books, "b.db")).handle;

    assert_eq!([first, same_path, after_closing], [1, 2, 3]);
    assert_eq!(
        failure(state.get(same_path)).code(),
        BookErrorCode::InvalidHandle
    );
}

#[test]
fn get_returns_the_registered_book() {
    let books = Books::new("state-get");
    let state = BookState::new();
    state.register(opened(&books, "a.db"));
    let info = state.register(opened(&books, "b.db"));

    assert_eq!(state.get(info.handle).unwrap().info, info);
}

#[test]
fn a_closed_handle_tells_what_to_do_for_each_operation() {
    let state = BookState::new();

    let reading = failure(state.get(7));
    assert_eq!(reading.code(), BookErrorCode::InvalidHandle);
    assert_eq!(
        reading.message(),
        "この定跡は閉じられています（ハンドル 7）。もう一度開いてください。"
    );

    let closing = failure(state.close(7));
    assert_eq!(closing.code(), BookErrorCode::InvalidHandle);
    assert_eq!(
        closing.message(),
        "この定跡は閉じられています（ハンドル 7）。操作は必要ありません。"
    );
}

#[test]
fn list_returns_every_open_book_in_handle_order() {
    let books = Books::new("state-list");
    let state = BookState::new();
    let infos: Vec<BookInfo> = (0..12)
        .map(|at| state.register(opened(&books, &format!("{at}.db"))))
        .collect();
    assert_eq!(state.list(), infos);

    drop(state.close(infos[0].handle).unwrap());
    assert_eq!(state.list(), infos[1..]);
}

#[test]
fn a_closed_book_is_released_when_the_last_reference_goes() {
    let books = Books::new("state-release");
    let state = BookState::new();
    let handle = state.register(opened(&books, "a.db")).handle;

    let held = state.get(handle).unwrap();
    let alive = Arc::downgrade(&held);
    drop(state.close(handle).unwrap());
    assert!(alive.upgrade().is_some());

    drop(held);
    assert!(alive.upgrade().is_none());
}

#[test]
fn a_failed_lookup_carries_the_path_of_the_book() {
    let books = Books::new("state-lookup");
    let mut bytes = ybb(&[(HIRATE_PACKED, &[(M_7G7F, 1, 1)])], true);
    bytes.truncate(bytes.len() - 2);
    let path = books.write("cut.ybb", bytes);
    let state = BookState::new();
    let info = state.register(contents_of(&path, BookFormat::YaneuraouYbb));

    let book = state.get(info.handle).unwrap();
    let err = failure(book.moves(&"startpos".parse().unwrap()));

    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    assert_eq!(err.path(), Some(info.path.as_str()));
}
