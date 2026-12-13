//! 読めなかった行を、**利用者が次に何をすればよいか**まで言える失敗にする。
//!
//! 定跡は配布物なので、直せるのは「別のものを取り直す」か「配布元へ言う」しかない。
//! だから何行目のどんな綴りで落ちたかを必ず添える —— 行番号が無いと、
//! 100 万行のファイルのどこが壊れているか誰にも分からない。
//!
//! 抜粋は `excerpt` が長さと不可視文字を抑える。ここでは組み立てだけを持つ。

use super::limits::MAX_LINE_BYTES;
use crate::book::error::{excerpt, format_size, BookError, BookErrorCode};

/// 失敗に行番号を前置する。
///
/// `to_book_key_in_file` は行の中身しか知らないので、位置はここで足す。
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

/// 局面が1つも書かれていないファイルの文面。
///
/// **2箇所から出る**（局面行に一度も当たらずに読み終わった場合と、注記だけの
/// 場合）。利用者から見れば同じ状況なので、同じ文面にする。
///
/// **原因を1つに断定しない。復帰操作に「取得し直す」を置かない。** ShogiHome は
/// 空の定跡を見出し1行だけのファイルとして書き出す（`storeYaneuraOuBook`。
/// 指し手が0の項目は書かないので、全ての指し手を消した定跡も同じ形になる）。
/// 利用者が自分で作ったばかりのファイルには取得元が無い。
pub(super) const EMPTY_OF_POSITIONS: &str = "この定跡には局面が1つも入っていない\
                                  （まだ何も記録されていないか、途中で切れている）。\
                                  別の定跡を開くこと";

/// 局面より先に来た行の診断。
///
/// **見出しの有無で変えない。** 見出しは要求しないので、先頭の局面行を失った
/// 切れかけの定跡は、見出しがあれば本体のループで、無ければ見出し探索のループで
/// 同じ形に当たる。診断が割れると、利用者は同じ壊れ方に別の説明を受ける。
/// **行の形で説明を分ける。** 指し手なら「切れたファイル」、そうでなければ
/// 「別の形式」。片方に寄せると、どちらかの利用者が事実でないことを言われる
/// （`<!DOCTYPE html>` に「指し手が書かれている」と言う／やねうら王の指し手行に
/// 「別の形式かもしれない」と言う）。
///
/// **どちらにも引用を付ける。** 行が見えないと、利用者は何が起きたか画面から
/// 確認できない。`looks_like_a_move` は形しか見ないので、普通の英文の1語目が
/// 指し手扱いになることがある。そのとき引用があれば読み手には分かる。
///
/// 指し手の形かどうか（`looks_like_a_move`）は読み手（oxshogi）が判じ、失敗の種類で渡してくる。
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

/// 局面の後ろの行の先頭が、指し手の形でない。
///
/// 検査しないと、ダウンロードが途中で切れて連結された HTML が `usi_move` として
/// フロントへ渡る（エラーは一切出ない）。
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

/// 注記でない行が [`MAX_LINE_BYTES`] を超えて改行が来ない。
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

/// 注記でない行が UTF-8 として読めない。
///
/// **形式違いの可能性を伝える。** `.bin` を `.db` に付け替えただけのファイルに
/// 「取得し直す」としか言えないと、何度やっても直らない。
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

/// `# NOE:` が申告した局面の数より、局面の行が少ない。
pub(super) fn fewer_than_declared(declared: u64, read: u64, path: &str) -> BookError {
    invalid_content(
        &format!(
            "定跡ファイルに {declared} 局面と書かれているが {read} 局面しか読めない。\
             途中で切れているかもしれない。取得し直すか、別の定跡を開くこと"
        ),
        path,
    )
}

/// 展開の見積もりが上限を超えた。
///
/// **展開の上限そのものを出さない。** ファイルの上限（`limits::MAX_FILE_BYTES`）は
/// 展開の上限より小さいので、その2つを並べると必ず「小さいファイルが大きい上限を超えた」と
/// 読める。出すのはファイルの大きさと、上限に当たるまでに読んだ量。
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
