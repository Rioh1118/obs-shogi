//! CSA の棋譜の読み取り。tsshogi が読み取れない表記の検査を隠蔽する。

use oxshogi::{import_csa, ImportedRecord, Record};

use crate::search::read::diagnosis::{parse_failed, unreadable_record, RecordError};
use crate::search::read::encoding::read_portable;
use crate::search::read::kifu_reader::says_nothing;
use crate::search::read::outcome::KifuReadError;

/// CSA の棋譜を読み取る。
///
/// 終局の文より後の行で読み取りが失敗した場合は、その行より前だけを棋譜として返す。
///
/// # エラー
///
/// `viewer_refuses` が検出した場合と、棋譜として読み取れない場合に返す。
pub(crate) fn parse_csa_portable(bytes: &[u8]) -> Result<Record, KifuReadError> {
    if let Some(refused) = viewer_refuses(bytes) {
        return Err(parse_failed(unreadable_record(refused)));
    }
    read_portable(bytes, |text| {
        let imported = read_up_to_the_first_error_after_the_end(text)?;
        match imported.skipped_lines.first() {
            Some(first) if says_nothing(&imported.record) => {
                Err(RecordError::CsaNothingRecognised {
                    line_number: first.line_number,
                    text: first.text.clone(),
                })
            }
            _ => Ok(imported),
        }
    })
}

fn read_up_to_the_first_error_after_the_end(text: &str) -> Result<ImportedRecord, RecordError> {
    match import_csa(text) {
        Err(error) if has_ended_before(text, error.line_number) => {
            let before: String = text
                .split_inclusive('\n')
                .take(error.line_number - 1)
                .collect();
            import_csa(&before).map_err(RecordError::Csa)
        }
        read => read.map_err(RecordError::Csa),
    }
}

fn has_ended_before(text: &str, line_number: usize) -> bool {
    text.lines()
        .take(line_number.saturating_sub(1))
        .any(|line| line.trim_start().starts_with('%'))
}

/// tsshogi の `importCSA` が読み取れない表記の行がある場合に、その行を示すエラーを返す。
///
/// 対象は、手番の文と `PI` の文の後に空白がある行と、盤面の行（`P1` から `P9`）の形式が異なる行である。
/// 指し手の誤りなど、他の理由で tsshogi が読み取れない棋譜は検出しない。
/// 文を ASCII のバイト列として比較するので、UTF-16 の棋譜では、常に `None` を返す。
pub(crate) fn viewer_refuses(bytes: &[u8]) -> Option<RecordError> {
    for (index, line) in what_the_viewer_reads(bytes)
        .split(|b| *b == b'\n')
        .enumerate()
    {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        // tsshogi の `parseLine` は、この3つの文字で開始する行を、カンマで区切らない。
        if matches!(line.first(), Some(b'\'' | b'N' | b'$')) {
            continue;
        }
        for statement in line.split(|b| *b == b',') {
            // tsshogi の `importCSA` は、手番の文の後にある見出しの文を無視する。
            if statement == b"+" || statement == b"-" {
                return None;
            }
            let why = if is_side_or_pi_with_trailing_blank(statement) {
                "the viewer does not read blanks after this statement"
            } else if is_rank(statement)
                && !(cells_the_viewer_reads(&statement[2..], 9) && rank_the_viewer_cuts(statement))
            {
                "the viewer does not read this rank of the board"
            } else {
                continue;
            };
            return Some(RecordError::CsaTheViewerRefuses(format!(
                "at line {}: {why}\n{}",
                index + 1,
                String::from_utf8_lossy(line)
            )));
        }
    }
    None
}

fn what_the_viewer_reads(bytes: &[u8]) -> &[u8] {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let end = bytes
        .iter()
        .rposition(|b| !b.is_ascii_whitespace())
        .map_or(0, |last| last + 1);
    let bytes = &bytes[..end];

    // tsshogi の `importCSA` は、「/」だけの行と、その後の行を削除してから読み取る。
    let separator = bytes.windows(2).enumerate().find_map(|(at, pair)| {
        let rest = &bytes[at + 2..];
        (pair == b"\n/"
            && (rest.is_empty() || rest.starts_with(b"\n") || rest.starts_with(b"\r\n")))
        .then_some(at)
    });
    separator.map_or(bytes, |at| &bytes[..at])
}

fn is_side_or_pi_with_trailing_blank(statement: &[u8]) -> bool {
    let end = statement
        .iter()
        .rposition(|b| !b.is_ascii_whitespace())
        .map_or(0, |last| last + 1);
    let trimmed = &statement[..end];
    trimmed.len() < statement.len()
        && (trimmed == b"+" || trimmed == b"-" || trimmed.starts_with(b"PI"))
}

fn is_rank(statement: &[u8]) -> bool {
    matches!(statement, [b'P', b'1'..=b'9', ..])
}

fn cells_the_viewer_reads(cells: &[u8], n: usize) -> bool {
    if n == 0 {
        return cells.is_empty();
    }
    match cells {
        [b' ', b'*', tail @ ..] => {
            cells_the_viewer_reads(tail, n - 1)
                || matches!(tail, [b' ', rest @ ..] if cells_the_viewer_reads(rest, n - 1))
        }
        [b'+' | b'-', a, b, tail @ ..] if a.is_ascii_uppercase() && b.is_ascii_uppercase() => {
            cells_the_viewer_reads(tail, n - 1)
        }
        _ => false,
    }
}

// tsshogi の `csaNameToPieceType` のキー。
const VIEWER_PIECE_NAMES: [&[u8]; 14] = [
    b"FU", b"KY", b"KE", b"GI", b"KI", b"KA", b"HI", b"OU", b"TO", b"NY", b"NK", b"NG", b"UM",
    b"RY",
];

// tsshogi の `parseRank` は、3文字ずつ読み取り、次の文字が「*」の場合は1文字前に戻る。
fn rank_the_viewer_cuts(statement: &[u8]) -> bool {
    let mut begin = 2;
    for _ in 0..9 {
        let section = statement
            .get(begin..(begin + 3).min(statement.len()))
            .unwrap_or_default();
        begin += 3;
        if statement.get(begin) == Some(&b'*') {
            begin -= 1;
        }
        match section {
            [b' ', ..] => {}
            [_, name @ ..] if VIEWER_PIECE_NAMES.contains(&name) => {}
            _ => return false,
        }
    }
    true
}
