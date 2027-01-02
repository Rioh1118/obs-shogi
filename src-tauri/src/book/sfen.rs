//! 局面の文字列の検査と、`oxshogi_book::BookKey` への変換。読み取れない理由の文の作成を隠蔽する。

use oxshogi_book::BookKey;

use crate::book::error::{BookError, BookErrorCode};
use crate::book::text::{excerpt, truncate};

/// [`measured_len`] が返す長さの上限。`docs/state-transitions/book-key-failures.md` の不変条件1に、値の根拠を記載している。
const MAX_INPUT_CHARS: usize = 256;

/// 1組の将棋の駒の数。
const PIECE_LIMITS: [(char, u32); 8] = [
    ('P', 18),
    ('L', 4),
    ('N', 4),
    ('S', 4),
    ('G', 4),
    ('B', 2),
    ('R', 2),
    ('K', 2),
];

/// フロントエンドが渡した局面を、定跡のキーに変換する。手数だけが異なる局面は、同じキーになる。
///
/// 空の升と持ち駒の表記の違いは正規化する。`position` と `sfen` は無視する。`startpos` は平手の開始局面である。
///
/// # エラー
///
/// 読み取れない局面と、`moves` を含む文字列は `InvalidSfen` を返す。`message` は、利用者が次に実行する操作を含む。
pub(super) fn to_book_key(input: &str) -> Result<BookKey, BookError> {
    book_key_or_reason(input).map_err(|reason| {
        BookError::new(
            BookErrorCode::InvalidSfen,
            format!(
                "{reason}（{}）。この局面では定跡を引けません。\
                 局面を動かしても変わらない場合は、不具合として報告してください。",
                excerpt(input)
            ),
        )
    })
}

/// 定跡のファイルに記載されている局面を、定跡のキーに変換する。受け付ける局面は [`to_book_key`] と同じである。
///
/// # エラー
///
/// 読み取れない局面は、ファイルの破損として `InvalidContent` を返す。行番号とパスは含めない。
pub(super) fn to_book_key_in_file(position: &str) -> Result<BookKey, BookError> {
    book_key_or_reason(position).map_err(|reason| {
        BookError::new(
            BookErrorCode::InvalidContent,
            format!(
                "定跡ファイルに読み込めない行があります（{reason}: {}）。ダウンロードし直すか、別の定跡を開いてください。",
                excerpt(position)
            ),
        )
    })
}

fn book_key_or_reason(input: &str) -> Result<BookKey, String> {
    check(input).map_err(|reason| truncate(&reason))?;
    input
        .parse()
        .map_err(|_| "局面として読み込めません".to_string())
}

/// `BookKey` より厳しく検査する。`BookKey` は、`abc1` のような手数と、`01P` のような持ち駒も受け付ける。
fn check(input: &str) -> Result<(), String> {
    if measured_len(input) > MAX_INPUT_CHARS {
        return Err("局面として長すぎます".to_string());
    }

    let mut tokens = input.split_whitespace().peekable();
    tokens.next_if_eq(&"position");
    if tokens.next_if_eq(&"startpos").is_some() {
        return reject_rest(tokens);
    }
    tokens.next_if_eq(&"sfen");

    let board = tokens.next().ok_or("局面が空です")?;
    let side = tokens.next().ok_or("手番がありません")?;
    let hands = tokens.next().ok_or("持ち駒がありません")?;
    if !matches!(side, "b" | "w") {
        return Err("手番が b でも w でもありません".to_string());
    }
    if let Some(ply) = tokens.next_if(|token| *token != "moves") {
        check_ply(ply)?;
    }
    reject_rest(tokens)?;

    let mut pieces = PieceCounts::default();
    check_board(board, &mut pieces)?;
    check_hands(hands, &mut pieces)?;
    pieces.check_limits()
}

fn measured_len(input: &str) -> usize {
    input
        .split_whitespace()
        .map(|token| token.chars().count() + 1)
        .sum()
}

fn reject_rest<'a>(mut tokens: impl Iterator<Item = &'a str>) -> Result<(), String> {
    match tokens.next() {
        None => Ok(()),
        Some("moves") => Err("局面の後ろに指し手が続いています".to_string()),
        Some(extra) => Err(format!("局面の後ろに余分な文字 {extra} があります")),
    }
}

fn check_ply(ply: &str) -> Result<(), String> {
    let is_decimal = ply.bytes().all(|byte| byte.is_ascii_digit());
    if !is_decimal || has_leading_zero(ply) {
        return Err(format!("手数が数値ではありません: {ply}"));
    }
    match ply.parse::<u32>() {
        Ok(_) => Ok(()),
        Err(_) => Err(format!("手数が大きすぎます: {ply}")),
    }
}

fn has_leading_zero(digits: &str) -> bool {
    digits.len() > 1 && digits.starts_with('0')
}

fn check_board(board: &str, pieces: &mut PieceCounts) -> Result<(), String> {
    let ranks = board.split('/').count();
    if ranks != 9 {
        return Err(format!("盤面が9段ではありません（{ranks}段）"));
    }
    for (rank, number) in board.split('/').zip(1..) {
        let files = count_files(rank, pieces).map_err(|reason| format!("{number}段目{reason}"))?;
        if files != 9 {
            return Err(format!("{number}段目の列数が9ではありません（{files}）"));
        }
    }
    Ok(())
}

/// 1段の升の数を返す。失敗の文は、段の番号の後に続く。
fn count_files(rank: &str, pieces: &mut PieceCounts) -> Result<u32, String> {
    let mut files = 0;
    let mut chars = rank.chars();
    while let Some(c) = chars.next() {
        let piece = match c {
            '1'..='9' => {
                files += c.to_digit(10).unwrap_or_default();
                continue;
            }
            '+' => {
                let promoted = chars.next().ok_or("の + の後ろに駒がありません")?;
                if matches!(promoted.to_ascii_uppercase(), 'G' | 'K') {
                    return Err(format!("に成れない駒 +{promoted} があります"));
                }
                promoted
            }
            piece => piece,
        };
        if !pieces.add(piece, 1) {
            return Err(format!("に駒でない文字 {piece} があります"));
        }
        files += 1;
    }
    Ok(files)
}

fn check_hands(hands: &str, pieces: &mut PieceCounts) -> Result<(), String> {
    if hands == "-" {
        return Ok(());
    }
    let mut rest = hands;
    while !rest.is_empty() {
        let digits_end = rest
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(rest.len());
        let (digits, after) = rest.split_at(digits_end);
        let count = hand_count(digits)?;

        let mut chars = after.chars();
        let piece = chars
            .next()
            .ok_or_else(|| format!("持ち駒の枚数 {digits} に駒が続いていません"))?;
        if matches!(piece, 'K' | 'k') || !pieces.add(piece, count) {
            return Err(format!("持ち駒にできない文字 {piece} があります"));
        }
        rest = chars.as_str();
    }
    Ok(())
}

fn hand_count(digits: &str) -> Result<u32, String> {
    if has_leading_zero(digits) {
        return Err(format!("持ち駒の枚数に先頭のゼロがあります（{digits}）"));
    }
    if digits.is_empty() {
        return Ok(1);
    }
    match digits.parse() {
        Ok(count @ 1..=18) => Ok(count),
        _ => Err(format!("持ち駒の枚数が範囲外です（{digits}）")),
    }
}

/// 盤と持ち駒の、駒の種類ごとの枚数。成駒は、成る前の駒として数える。
#[derive(Default)]
struct PieceCounts {
    black: [u32; PIECE_LIMITS.len()],
    white: [u32; PIECE_LIMITS.len()],
}

impl PieceCounts {
    /// `count` 枚を加算する。大文字は先手、小文字は後手の駒である。駒ではない文字の場合は `false` を返す。
    fn add(&mut self, piece: char, count: u32) -> bool {
        let kind = piece.to_ascii_uppercase();
        let Some(index) = PIECE_LIMITS
            .iter()
            .position(|(limited, _)| *limited == kind)
        else {
            return false;
        };
        let side = if piece.is_ascii_lowercase() {
            &mut self.white
        } else {
            &mut self.black
        };
        side[index] += count;
        true
    }

    fn check_limits(&self) -> Result<(), String> {
        for ((kind, limit), (black, white)) in
            PIECE_LIMITS.iter().zip(self.black.iter().zip(&self.white))
        {
            let total = black + white;
            if total > *limit {
                return Err(format!("{kind} が{total}枚あります（最大{limit}枚）"));
            }
            if *kind == 'K' && *black.max(white) > 1 {
                return Err("同じ側に玉が2枚以上あります".to_string());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
