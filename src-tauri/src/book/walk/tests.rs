use std::sync::Arc;

use super::*;
use crate::book::fixtures::{failure, ybb, Books, AFTER_7G7F, HIRATE, HIRATE_PACKED, M_7G7F};
use crate::book::open::{open_at, BookPath};
use crate::book::state::BookState;

fn book(books: &Books, name: &str, bytes: impl AsRef<[u8]>) -> Arc<OpenBook> {
    let path = books.write(name, bytes);
    let path = BookPath::new(&path.to_string_lossy()).expect("絶対パス");
    let state = BookState::new();
    let info = state.register(open_at(&path).expect("開けるはず"));
    state.get(info.handle).expect("登録したばかり")
}

fn walked(book: &OpenBook, moves: &[&str]) -> Result<Vec<BookLine>, BookError> {
    let moves: Vec<String> = moves.iter().map(ToString::to_string).collect();
    walk_lines(book, &HIRATE.parse().expect("鍵にできる局面"), &moves)
}

fn line(usi_move: &str, plies: u32, stopped: BookWalkStop) -> BookLine {
    BookLine {
        usi_move: usi_move.to_string(),
        plies,
        stopped,
    }
}

#[test]
fn the_lines_come_back_in_the_order_they_were_asked() {
    let books = Books::new("walk-order");
    let db = format!("sfen {HIRATE}\n7g7f\nsfen {AFTER_7G7F}\n3c3d\n");

    let lines = walked(&book(&books, "a.db", db), &["5e5f", "7g7f", "2g2f"]).expect("辿れるはず");

    assert_eq!(
        lines,
        [
            line("5e5f", 0, BookWalkStop::BrokenMove),
            line("7g7f", 2, BookWalkStop::OutOfBook),
            line("2g2f", 1, BookWalkStop::OutOfBook),
        ]
    );
}

#[test]
fn a_king_drop_breaks_only_its_own_line() {
    let books = Books::new("walk-king-drop");
    let db = format!("sfen {HIRATE}\n7g7f\nsfen {AFTER_7G7F}\nK*5e\n");

    let lines = walked(&book(&books, "a.db", db), &["K*5e", "7g7f", "2g2f"]).expect("辿れるはず");

    assert_eq!(
        lines,
        [
            line("K*5e", 0, BookWalkStop::BrokenMove),
            line("7g7f", 1, BookWalkStop::BrokenMove),
            line("2g2f", 1, BookWalkStop::OutOfBook),
        ]
    );
}

#[test]
fn only_the_first_move_of_a_position_is_followed() {
    let books = Books::new("walk-first");
    let db = format!("sfen {HIRATE}\n7g7f\nsfen {AFTER_7G7F}\n5e5f\n3c3d\n");

    let lines = walked(&book(&books, "a.db", db), &["7g7f"]).expect("辿れるはず");

    assert_eq!(lines, [line("7g7f", 1, BookWalkStop::BrokenMove)]);
}

#[test]
fn a_failure_of_the_book_reads_the_same_as_a_failed_lookup() {
    const BEFORE_HIRATE: &str = "lnsg1gsnl/1r2k2b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
    let books = Books::new("walk-failure");
    let mut cut = ybb(&[(HIRATE_PACKED, &[(M_7G7F, 1, 1)])], true);
    cut.truncate(cut.len() - 1);
    let broken = book(&books, "a.ybb", cut);

    let looked = failure(broken.moves(&HIRATE.parse().unwrap()));
    let walked = failure(walk_lines(
        &broken,
        &BEFORE_HIRATE.parse().unwrap(),
        &["5b5a".to_string()],
    ));

    assert_eq!(walked.code(), BookErrorCode::InvalidContent);
    assert_eq!(walked.path(), Some(broken.info.path.as_str()));
    assert_eq!(walked.to_string(), looked.to_string());
}
