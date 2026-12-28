//! 持ち駒の表記の検査と正規化。

use std::fmt::Write;

use super::counts::hand_count::HandCount;
use super::counts::PieceCounts;

// USI の SFEN の持ち駒の順序（飛、角、金、銀、桂、香、歩）。`oxshogi_book::BookKey` も、この順序で記載する。
// TODO(#291): 配布されている定跡をフィクスチャに追加して、やねうら王がこの順序で持ち駒を記載することを検査する。
pub(super) const HAND_PIECES: [char; 7] = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];

/// SFEN の持ち駒を検査して、先手、後手の順に並べた表記を返す。持ち駒の数を `counts` に加算する。
///
/// 駒の数が1組の駒の数を超えるかどうかは検査しない。盤の駒と合計した後に [`PieceCounts::validate`] で検査する。
///
/// # エラー
///
/// 持ち駒にできない文字がある場合と、枚数を読み取れない場合に、理由の文を返す。
pub(super) fn normalize_hands(hands: &str, counts: &mut PieceCounts) -> Result<String, String> {
    if hands == "-" {
        return Ok("-".to_string());
    }

    let mut hand_counts = [[0u32; HAND_PIECES.len()]; 2];
    let mut chars = hands.chars().peekable();

    while chars.peek().is_some() {
        let mut digits = String::new();
        while let Some(&c) = chars.peek() {
            if !c.is_ascii_digit() {
                break;
            }
            digits.push(c);
            chars.next();
        }

        let count = HandCount::parse(&digits)?;

        let piece = chars
            .next()
            .ok_or_else(|| format!("持駒の枚数 {digits} に駒が続いていない"))?;
        let index = HAND_PIECES
            .iter()
            .position(|p| *p == piece.to_ascii_uppercase())
            .ok_or_else(|| format!("持駒にできない文字 {piece} がある"))?;

        counts.add_many(piece, count)?;

        let side = usize::from(piece.is_ascii_lowercase());
        hand_counts[side][index] += count.get();
    }

    let mut out = String::new();
    for (side, row) in hand_counts.iter().enumerate() {
        for (index, &count) in row.iter().enumerate() {
            if count == 0 {
                continue;
            }
            if count > 1 {
                let _ = write!(out, "{count}");
            }
            let piece = HAND_PIECES[index];
            out.push(if side == 0 {
                piece
            } else {
                piece.to_ascii_lowercase()
            });
        }
    }

    Ok(out)
}
