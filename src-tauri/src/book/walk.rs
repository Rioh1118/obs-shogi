//! 指し手の後の手順の、定跡に登録されている手数の計算。失敗の文と、ログの出力を隠蔽する。

use oxshogi_book::BookKey;

use crate::book::contents;
use crate::book::error::{BookError, BookErrorCode};
use crate::book::state::OpenBook;
use crate::book::text::{excerpt, truncate_path};
use crate::book::types::{BookLine, BookWalkStop};

/// `start` の局面から、`moves` の指し手ごとに手順をたどる。結果の順序は `moves` と同じである。
///
/// 2手目からは、定跡の最初に記載されている指し手を使用する。定跡にない指し手を `moves` に指定した場合も、
/// 失敗にしない。ファイルを読み取る場合があるので、非同期の処理からは `spawn_blocking` の中で呼び出す。
///
/// # エラー
///
/// 定跡の検索が失敗した場合は、[`OpenBook::moves`] と同じ失敗を返す。
pub(super) fn walk_lines(
    book: &OpenBook,
    start: &BookKey,
    moves: &[String],
) -> Result<Vec<BookLine>, BookError> {
    let lines: Vec<BookLine> = oxshogi_book::walk(&mut &book.contents, start, moves)
        .map_err(|err| explain(err).with_path(&book.info.path))?
        .into_iter()
        .map(BookLine::from)
        .collect();
    log_broken_moves(&book.info.path, &lines);
    Ok(lines)
}

fn explain(err: oxshogi_book::BookError) -> BookError {
    match err {
        oxshogi_book::BookError::InvalidKey(reason) => BookError::new(
            BookErrorCode::Unknown,
            format!(
                "定跡を辿り始める局面を読み込めませんでした（{}）。不具合として報告してください。",
                excerpt(&reason.to_string())
            ),
        ),
        err => contents::explain(err),
    }
}

fn log_broken_moves(path: &str, lines: &[BookLine]) {
    let mut broken = lines
        .iter()
        .filter(|line| line.stopped == BookWalkStop::BrokenMove);
    if let Some(first) = broken.next() {
        log::warn!(
            "[book] 定跡の線を辿れない path={} 線の先頭={} 他{}本",
            truncate_path(path),
            excerpt(&first.usi_move),
            broken.count()
        );
    }
}

#[cfg(test)]
mod tests;
