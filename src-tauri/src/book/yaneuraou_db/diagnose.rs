//! `.db` を読み取れない場合の失敗の文。行番号、引用、次に実行する操作の組み立てを隠蔽する。

use super::limits::MAX_LINE_BYTES;
use crate::book::error::{excerpt, format_size, BookError, BookErrorCode};

/// 失敗の `message` の先頭に行番号を追加する。種類とパスは変更しない。
pub(super) fn annotate_line(err: BookError, line_number: u64) -> BookError {
    let annotated = BookError::new(err.code(), format!("{line_number}行目: {}", err.message()));
    match err.path() {
        Some(path) => annotated.with_path(path),
        None => annotated,
    }
}

pub(super) fn invalid_content(message: &str, path: &str) -> BookError {
    BookError::new(BookErrorCode::InvalidContent, message).with_path(path)
}

/// 局面が1つもないファイルの文。
pub(super) const EMPTY_OF_POSITIONS: &str = "この定跡には局面が1つも入っていない\
                                  （まだ何も記録されていないか、途中で切れている）。\
                                  別の定跡を開くこと";

/// 最初の局面の行より前に、注釈ではない行がある場合の失敗を返す。
///
/// `looks_like_a_move` は、行の先頭が指し手の形式かどうかである。途中までしかないファイルと、
/// 別の形式のファイルで、文を分ける。
pub(super) fn before_any_position(
    line_number: u64,
    line: &str,
    looks_like_a_move: bool,
    path: &str,
) -> BookError {
    let message = if looks_like_a_move {
        format!(
            "局面より先に指し手が書かれている（{line_number}行目: {}）。\
             途中で切れたファイルかもしれない。取得し直すか、別の定跡を開くこと",
            excerpt(line)
        )
    } else {
        format!(
            "やねうら王テキスト定跡として読めない（{line_number}行目: {}）。\
             別の形式のファイルかもしれない。取得し直すか、別の定跡を開くこと",
            excerpt(line)
        )
    };
    invalid_content(&message, path)
}

/// 局面の行の後の行を、指し手として読み取れない場合の失敗を返す。`token` は行の先頭の語である。
pub(super) fn not_a_move(line_number: u64, token: &str, path: &str) -> BookError {
    invalid_content(
        &format!(
            "{line_number}行目が指し手として読めない（{}）。別のファイルが連結されて\
             いるかもしれない。取得し直すか、別の定跡を開くこと",
            excerpt(token)
        ),
        path,
    )
}

pub(super) fn line_too_long(line_number: u64, path: &str) -> BookError {
    invalid_content(
        &format!(
            "{line_number}行目が長すぎる（{} を超えている）。定跡ファイルでは\
             ないかもしれない。別のファイルを選択し直すこと",
            format_size(MAX_LINE_BYTES as u64)
        ),
        path,
    )
}

pub(super) fn not_utf8(line_number: u64, path: &str) -> BookError {
    invalid_content(
        &format!(
            "やねうら王テキスト定跡 (.db) として読めない\
             （{line_number}行目に文字として読めないバイトがある）。\
             別の形式のファイルかもしれない。取得し直すか、別の定跡を開くこと"
        ),
        path,
    )
}

/// 読み取った局面の数が、ファイルの `# NOE:` が宣言する数より少ない場合の失敗を返す。
pub(super) fn fewer_than_declared(declared: u64, read: u64, path: &str) -> BookError {
    invalid_content(
        &format!(
            "定跡ファイルに {declared} 局面と書かれているが {read} 局面しか読めない。\
             途中で切れているかもしれない。取得し直すか、別の定跡を開くこと"
        ),
        path,
    )
}

/// 展開後の見積もりが上限を超えた場合の失敗を返す。`consumed` は、上限に達するまでに読み取ったバイト数である。
pub(super) fn too_large_to_expand(file_size: u64, consumed: u64, path: &str) -> BookError {
    BookError::new(
        BookErrorCode::TooLarge,
        format!(
            "この定跡は展開するとメモリに収まらない（{} のうち先頭 {} を読んだ\
             ところで上限）。この形の定跡なら {} 程度までにすること",
            format_size(file_size),
            format_size(consumed),
            format_size(consumed)
        ),
    )
    .with_path(path)
}
