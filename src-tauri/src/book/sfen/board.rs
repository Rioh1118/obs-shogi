//! 盤面の表記の検査と正規化。

use std::fmt::Write;

use super::counts::PieceCounts;

/// SFEN の盤面を検査して、連続する空の升を1つの数にまとめた表記を返す。盤の駒の数を `counts` に加算する。
///
/// # エラー
///
/// 9段×9列ではない場合、駒ではない文字がある場合、成れない駒に `+` が付いている場合に、理由の文を返す。
pub(super) fn normalize_board(board: &str, counts: &mut PieceCounts) -> Result<String, String> {
    let ranks: Vec<&str> = board.split('/').collect();
    if ranks.len() != 9 {
        return Err(format!("盤面が9段ではない（{}段）", ranks.len()));
    }

    let mut out = String::with_capacity(board.len());

    for (i, rank) in ranks.iter().enumerate() {
        if i > 0 {
            out.push('/');
        }

        let mut files = 0u32;
        let mut empty = 0u32;
        let mut chars = rank.chars();

        while let Some(c) = chars.next() {
            match c {
                '1'..='9' => {
                    empty += c.to_digit(10).expect("1-9 は必ず数字");
                    files += c.to_digit(10).expect("1-9 は必ず数字");
                    continue;
                }
                '+' => {
                    let promoted = chars
                        .next()
                        .ok_or_else(|| format!("{}段目の + の後ろに駒が無い", i + 1))?;
                    if matches!(promoted.to_ascii_uppercase(), 'G' | 'K') {
                        return Err(format!("{}段目に成れない駒 +{promoted} がある", i + 1));
                    }
                    counts
                        .add(promoted)
                        .map_err(|reason| format!("{}段目に{reason}", i + 1))?;
                    flush_empty(&mut out, &mut empty);
                    out.push('+');
                    out.push(promoted);
                    files += 1;
                }
                _ => {
                    counts
                        .add(c)
                        .map_err(|reason| format!("{}段目に{reason}", i + 1))?;
                    flush_empty(&mut out, &mut empty);
                    out.push(c);
                    files += 1;
                }
            }
        }

        flush_empty(&mut out, &mut empty);

        if files != 9 {
            return Err(format!("{}段目の列数が9ではない（{files}）", i + 1));
        }
    }

    Ok(out)
}

fn flush_empty(out: &mut String, empty: &mut u32) {
    if *empty > 0 {
        let _ = write!(out, "{empty}");
        *empty = 0;
    }
}
