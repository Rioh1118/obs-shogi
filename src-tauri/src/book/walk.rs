//! 指し手の後の手順の、定跡に登録されている手数の計算。`oxshogi_book` との型の変換を隠蔽する。

use crate::book::error::{excerpt, truncate_path, BookError, BookErrorCode};
use crate::book::reader::BookReader;
use crate::book::session::BookSession;
use oxshogi_book::{BookEntry, BookKey};
use serde::Serialize;

/// 1つの指し手から手順をたどった結果。
#[derive(Serialize, Debug, Clone, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookLine {
    /// 最初の指し手。指定された文字列をそのまま返す
    pub usi_move: String,
    /// 最初の指し手を含む、進めた手数。
    ///
    /// 1 は、指した後の局面が定跡にないことを示す。0 は、最初の指し手を指せないことを示す
    pub plies: u32,
    pub stopped: BookWalkStop,
}

/// 手順をたどる処理を終了した理由。
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum BookWalkStop {
    /// 次の局面が定跡にない
    OutOfBook,
    /// 手数の上限（64手）に達した。その後の手順が定跡にある場合がある
    DepthCap,
    /// 定跡の指し手を、その局面で指せない。反則の指し手を含む
    BrokenMove,
}

/// `start` の局面から、`moves` の指し手ごとに手順をたどる。結果の順序は `moves` と同じである。
///
/// 2手目からは、定跡の最初に記載されている指し手を使用する。定跡にない指し手を `moves` に指定した場合も、
/// 失敗にしない。ファイルを読み取る場合があるので、非同期の処理からは `spawn_blocking` の中で呼び出す。
///
/// # エラー
///
/// 定跡の検索が失敗した場合は、[`BookReader::lookup`] の失敗をそのまま返す。
pub(crate) fn walk_lines(
    book: &BookSession,
    start: &BookKey,
    moves: &[String],
) -> Result<Vec<BookLine>, BookError> {
    let mut shared = SharedReader {
        reader: book.reader.as_ref(),
        failure: None,
    };
    let mut lines = Vec::with_capacity(moves.len());
    for first in moves {
        match oxshogi_book::walk(&mut shared, start, std::slice::from_ref(first)) {
            Ok(walked) => lines.extend(walked.into_iter().map(BookLine::from)),
            Err(err) => {
                return Err(shared
                    .failure
                    .take()
                    .unwrap_or_else(|| unwalkable(&err, &book.info.path)))
            }
        }
    }

    log_broken_moves(&book.info.path, &lines);

    Ok(lines)
}

struct SharedReader<'a> {
    reader: &'a dyn BookReader,
    failure: Option<BookError>,
}

impl oxshogi_book::BookReader for SharedReader<'_> {
    fn find(&mut self, key: &BookKey) -> Result<Option<BookEntry>, oxshogi_book::BookError> {
        match self.reader.lookup(key) {
            Ok(moves) => Ok(moves.into_iter().next().map(|top| BookEntry {
                ply: None,
                moves: vec![oxshogi_book::BookMove::new(top.usi_move)],
            })),
            Err(err) => {
                let held = std::io::Error::other(err.message().to_string());
                self.failure = Some(err);
                Err(oxshogi_book::BookError::Io(held))
            }
        }
    }
}

fn unwalkable(err: &oxshogi_book::BookError, path: &str) -> BookError {
    BookError::new(
        BookErrorCode::Unknown,
        format!(
            "定跡を辿り始める局面を読めなかった（{}）。不具合として報告すること",
            excerpt(&err.to_string())
        ),
    )
    .with_path(path)
}

impl From<oxshogi_book::BookLine> for BookLine {
    fn from(walked: oxshogi_book::BookLine) -> Self {
        Self {
            usi_move: walked.usi_move,
            plies: walked.plies,
            stopped: match walked.stopped {
                oxshogi_book::BookWalkStop::OutOfBook => BookWalkStop::OutOfBook,
                oxshogi_book::BookWalkStop::DepthCap => BookWalkStop::DepthCap,
                oxshogi_book::BookWalkStop::BrokenMove => BookWalkStop::BrokenMove,
                // `oxshogi_book::BookWalkStop` は `#[non_exhaustive]` なので、全部の種類を列挙できない。
                _ => BookWalkStop::BrokenMove,
            },
        }
    }
}

fn log_broken_moves(path: &str, lines: &[BookLine]) {
    let mut broken = lines
        .iter()
        .filter(|line| line.stopped == BookWalkStop::BrokenMove);

    let Some(first) = broken.next() else {
        return;
    };
    let rest = broken.count();

    log::warn!(
        "[book] 定跡の線を辿れない path={} 線の先頭={} 他{rest}本",
        truncate_path(path),
        excerpt(&first.usi_move)
    );
}

#[cfg(test)]
mod tests {

    use super::*;
    use crate::book::types::{BookFormat, BookInfo, BookMove};
    use std::collections::HashMap;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const AFTER_7G7F: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";

    fn key(sfen: &str) -> BookKey {
        sfen.parse().expect("鍵にできる局面")
    }

    fn book_move(usi: &str) -> BookMove {
        BookMove {
            usi_move: usi.to_string(),
            ponder: None,
            value: None,
            depth: None,
            count: None,
        }
    }

    struct MapReader(HashMap<BookKey, Vec<BookMove>>);

    impl BookReader for MapReader {
        fn lookup(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Ok(self.0.get(key).cloned().unwrap_or_default())
        }
    }

    struct FailingReader;

    impl BookReader for FailingReader {
        fn lookup(&self, _key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Err(BookError::new(
                BookErrorCode::InvalidContent,
                "やねうら王バイナリ定跡として読めない（途中で切れている）。取得し直すか、別の定跡を開くこと",
            )
            .with_path("/books/walk.ybb"))
        }
    }

    fn session(reader: Box<dyn BookReader>) -> BookSession {
        BookSession {
            info: BookInfo {
                handle: 1,
                path: "/books/walk.db".to_string(),
                format: BookFormat::YaneuraouDb,
                position_count: Some(1),
                dropped_fields: Some(0),
            },
            reader,
        }
    }

    #[test]
    fn the_lines_come_back_in_the_front_shape() {
        let book = session(Box::new(MapReader(HashMap::from([
            (key(HIRATE), vec![book_move("7g7f")]),
            (key(AFTER_7G7F), vec![book_move("3c3d")]),
        ]))));
        let asked = ["5e5f".to_string(), "7g7f".to_string(), "2g2f".to_string()];

        let lines = walk_lines(&book, &key(HIRATE), &asked).expect("辿れるはず");

        assert_eq!(
            lines,
            [
                BookLine {
                    usi_move: "5e5f".to_string(),
                    plies: 0,
                    stopped: BookWalkStop::BrokenMove,
                },
                BookLine {
                    usi_move: "7g7f".to_string(),
                    plies: 2,
                    stopped: BookWalkStop::OutOfBook,
                },
                BookLine {
                    usi_move: "2g2f".to_string(),
                    plies: 1,
                    stopped: BookWalkStop::OutOfBook,
                },
            ]
        );
    }

    #[test]
    fn a_king_drop_breaks_only_its_own_line() {
        let book = session(Box::new(MapReader(HashMap::from([
            (key(HIRATE), vec![book_move("7g7f")]),
            (key(AFTER_7G7F), vec![book_move("k*5e")]),
        ]))));
        let asked = ["K*5e".to_string(), "7g7f".to_string(), "2g2f".to_string()];

        let lines = walk_lines(&book, &key(HIRATE), &asked).expect("辿れるはず");

        assert_eq!(
            lines,
            [
                BookLine {
                    usi_move: "K*5e".to_string(),
                    plies: 0,
                    stopped: BookWalkStop::BrokenMove,
                },
                BookLine {
                    usi_move: "7g7f".to_string(),
                    plies: 1,
                    stopped: BookWalkStop::BrokenMove,
                },
                BookLine {
                    usi_move: "2g2f".to_string(),
                    plies: 1,
                    stopped: BookWalkStop::OutOfBook,
                },
            ]
        );
    }

    #[test]
    fn a_failure_of_the_book_comes_back_as_it_was() {
        let book = session(Box::new(FailingReader));

        let err = walk_lines(&book, &key(HIRATE), &["7g7f".to_string()]).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/walk.ybb"));
        assert!(
            err.message().contains("途中で切れている"),
            "{}",
            err.message()
        );
    }
}
