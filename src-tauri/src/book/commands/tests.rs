use std::path::Path;
use std::thread;

use tauri::async_runtime::block_on;

use super::*;
use crate::book::fixtures::{failure, Books, HIRATE};

fn open_file(state: &BookState, path: &Path) -> Result<BookInfo, BookError> {
    let path = path.to_string_lossy().into_owned();
    block_on(open(state, OpenBookInput { path }))
}

fn at(handle: BookHandle, sfen: &str) -> LookupBookMovesInput {
    LookupBookMovesInput {
        handle,
        sfen: sfen.to_string(),
    }
}

#[test]
fn the_entry_opens_looks_up_and_closes() {
    let books = Books::new("entry-round-trip");
    let path = books.write("a.db", format!("sfen {HIRATE}\n7g7f none 50 32 1\n"));
    let state = BookState::new();

    let info = open_file(&state, &path).expect("開けるはず");
    assert_eq!(info.position_count, Some(1));
    assert_eq!(info.dropped_fields, Some(0));
    assert_eq!(state.list(), std::slice::from_ref(&info));

    let moves = block_on(lookup(&state, at(info.handle, HIRATE))).expect("引けるはず");
    assert_eq!(moves.len(), 1);

    let input = BookHandleInput {
        handle: info.handle,
    };
    block_on(close(&state, input.clone())).expect("閉じられるはず");
    assert!(state.list().is_empty());
    assert_eq!(
        failure(block_on(close(&state, input))).code(),
        BookErrorCode::InvalidHandle
    );
}

#[test]
fn a_failed_open_registers_nothing() {
    let books = Books::new("entry-failed-open");
    let path = books.write("broken.db", "not a book\n");
    let state = BookState::new();

    let err = failure(open_file(&state, &path));

    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    assert!(state.list().is_empty(), "失敗したのにハンドルが残っている");
}

#[test]
fn a_closed_handle_is_reported_before_a_broken_position() {
    let books = Books::new("entry-order");
    let state = BookState::new();
    let path = books.write("a.db", format!("sfen {HIRATE}\n7g7f\n"));
    let handle = open_file(&state, &path).expect("開けるはず").handle;
    let codes = |handle| {
        let position = at(handle, "壊れた局面");
        let moves = Vec::new();
        [
            failure(block_on(lookup(&state, position.clone()))).code(),
            failure(block_on(walk(
                &state,
                WalkBookLinesInput { position, moves },
            )))
            .code(),
        ]
    };

    assert_eq!(codes(handle), [BookErrorCode::InvalidSfen; 2]);
    assert_eq!(codes(handle + 1), [BookErrorCode::InvalidHandle; 2]);
}

#[test]
fn a_crash_of_the_job_comes_back_as_a_failure_and_the_book_stays_open() {
    let books = Books::new("entry-crash");
    let state = BookState::new();
    let path = books.write("a.db", format!("sfen {HIRATE}\n7g7f\n"));
    let info = open_file(&state, &path).expect("開けるはず");

    let err = failure(block_on(with_book(
        &state,
        info.handle,
        |_| -> Result<(), _> { panic!("テストで発生させたパニック") },
    )));

    assert_eq!(err.code(), BookErrorCode::Unknown);
    assert_eq!(err.path(), Some(info.path.as_str()));
    assert!(
        err.message()
            .ends_with("この定跡を閉じてから、もう一度開いてください。"),
        "{}",
        err.message()
    );
    assert_eq!(
        block_on(lookup(&state, at(info.handle, HIRATE)))
            .map(|moves| moves.len())
            .ok(),
        Some(1)
    );
}

#[test]
fn a_job_on_a_book_and_what_it_holds_stay_on_another_thread() {
    struct ReportsItsThread(std::sync::mpsc::Sender<thread::ThreadId>);
    impl Drop for ReportsItsThread {
        fn drop(&mut self) {
            let _ = self.0.send(thread::current().id());
        }
    }

    let books = Books::new("entry-thread");
    let state = BookState::new();
    let path = books.write("a.db", format!("sfen {HIRATE}\n7g7f\n"));
    let handle = open_file(&state, &path).expect("開けるはず").handle;

    let (sender, receiver) = std::sync::mpsc::channel();
    let guard = ReportsItsThread(sender);
    let ran_on = block_on(with_book(&state, handle, move |_| {
        let _guard = guard;
        Ok(thread::current().id())
    }))
    .expect("成功するはず");

    assert_ne!(ran_on, thread::current().id());
    assert_eq!(receiver.recv(), Ok(ran_on));
}
