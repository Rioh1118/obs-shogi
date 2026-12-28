//! `.db` の全体の読み取りと展開。`oxshogi_book` の失敗から、行の引用を含む日本語の文を作成する処理を隠蔽する。

use super::diagnose::{
    annotate_line, before_any_position, fewer_than_declared, invalid_content, line_too_long,
    not_a_move, not_utf8, too_large_to_expand, EMPTY_OF_POSITIONS,
};
use super::limits::{MAX_EXPANDED_BYTES, MAX_LINE_BYTES};
use crate::book::error::{excerpt, truncate_path, BookError, BookErrorCode};
use crate::book::sfen::key::to_book_key_in_file;
use crate::book::types::BookMove;
use oxshogi_book::{read_yaneuraou_db, Book, BookKey, DbLimits, ExpandedBook, InvalidDbLineError};
use std::io::{BufRead, Read, Seek, SeekFrom};
use std::path::Path;

/// メモリに展開した `.db`。検索のときに、ファイルを読み取らない。
pub(crate) struct YaneuraouDbReader {
    book: Book,
    dropped_fields: u64,
}

impl YaneuraouDbReader {
    pub(crate) fn position_count(&self) -> u64 {
        self.book.len() as u64
    }

    /// 読み取れなかったフィールド（応手、評価値、深さ、出現回数）の数。
    pub(crate) fn dropped_fields(&self) -> u64 {
        self.dropped_fields
    }
}

impl crate::book::reader::BookReader for YaneuraouDbReader {
    fn lookup(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
        Ok(self
            .book
            .get(key)
            .map(|entry| entry.moves.iter().map(BookMove::from).collect())
            .unwrap_or_default())
    }
}

/// `.db` の全体を同期で読み取って展開する。`size` は、失敗の文に含めるファイルの大きさである。
///
/// 値を読み取れないフィールドは `None` にして、処理を続ける。
///
/// # エラー
///
/// 読み取れない場合は OS のエラー、行または局面の数が形式の規則に一致しない場合は `InvalidContent`、
/// 展開後の見積もりが上限を超える場合は `TooLarge` を返す。
pub(crate) fn load(path: &Path, size: u64) -> Result<YaneuraouDbReader, BookError> {
    let shown = path.to_string_lossy();

    let file = std::fs::File::open(path).map_err(|e| BookError::from_io(e, shown.clone()))?;
    let expanded = parse(std::io::BufReader::new(file), &shown, size)?;
    Ok(YaneuraouDbReader {
        dropped_fields: expanded.dropped_fields,
        book: expanded.book,
    })
}

fn parse<R: BufRead + Seek>(
    reader: R,
    path: &str,
    file_size: u64,
) -> Result<ExpandedBook, BookError> {
    parse_limited(reader, path, MAX_EXPANDED_BYTES, file_size)
}

fn parse_limited<R: BufRead + Seek>(
    mut reader: R,
    path: &str,
    max_bytes: u64,
    file_size: u64,
) -> Result<ExpandedBook, BookError> {
    let limits = DbLimits {
        max_line_bytes: MAX_LINE_BYTES,
        max_expanded_bytes: max_bytes,
    };
    let expanded = match read_yaneuraou_db(&mut reader, &limits) {
        Ok(expanded) => expanded,
        Err(err) => return Err(failure(err, &mut reader, path, file_size)),
    };

    if expanded.dropped_fields > 0 {
        log::warn!(
            "[book] 読めない欄を読み飛ばした path={} 欄={}",
            truncate_path(path),
            expanded.dropped_fields
        );
    }
    if !expanded.last_line_terminated {
        log::warn!(
            "[book] 定跡ファイルが改行で終わっていない path={} 局面数={}",
            truncate_path(path),
            expanded.book.len()
        );
    }

    Ok(expanded)
}

fn failure<R: BufRead + Seek>(
    err: oxshogi_book::BookError,
    reader: &mut R,
    path: &str,
    file_size: u64,
) -> BookError {
    match err {
        oxshogi_book::BookError::Io(err) => BookError::from_io(err, path),
        oxshogi_book::BookError::InvalidDbLine { line, reason } => {
            line_failure(line, reason, reader, path)
        }
        oxshogi_book::BookError::NoPositions => invalid_content(EMPTY_OF_POSITIONS, path),
        oxshogi_book::BookError::Truncated { declared, read } => {
            fewer_than_declared(declared, read, path)
        }
        oxshogi_book::BookError::TooLarge { read_bytes } => {
            too_large_to_expand(file_size, read_bytes, path)
        }
        // `oxshogi_book::BookError` は `#[non_exhaustive]` なので、全部の種類を列挙できない。
        other => unexpected(&other.to_string(), path),
    }
}

fn line_failure<R: BufRead + Seek>(
    line: u64,
    reason: InvalidDbLineError,
    reader: &mut R,
    path: &str,
) -> BookError {
    match reason {
        InvalidDbLineError::TooLong => line_too_long(line, path),
        InvalidDbLineError::NotUtf8 => not_utf8(line, path),
        InvalidDbLineError::MoveBeforePosition(quoted) => {
            let text = reread(reader, line).unwrap_or(quoted);
            before_any_position(line, &text, true, path)
        }
        InvalidDbLineError::NotABookLine(quoted) => {
            let text = reread(reader, line).unwrap_or(quoted);
            before_any_position(line, &text, false, path)
        }
        InvalidDbLineError::NotAMove(quoted) => {
            let text = reread(reader, line);
            let token = text.as_deref().map_or(quoted.as_str(), |text| {
                text.split(' ').next().unwrap_or(text)
            });
            not_a_move(line, token, path)
        }
        InvalidDbLineError::InvalidPosition(reason) => {
            let checked = reread(reader, line).and_then(|text| {
                let position = text.strip_prefix("sfen ")?;
                to_book_key_in_file(position, path).err()
            });
            match checked {
                Some(err) => annotate_line(err, line),
                None => annotate_line(
                    BookError::new(
                        BookErrorCode::InvalidContent,
                        format!(
                            "定跡ファイルに読めない行がある（{}）。取得し直すか、別の定跡を開くこと",
                            excerpt(&reason.to_string())
                        ),
                    )
                    .with_path(path),
                    line,
                ),
            }
        }
        // `oxshogi_book::InvalidDbLineError` は `#[non_exhaustive]` なので、全部の種類を列挙できない。
        other => annotate_line(unexpected(&other.to_string(), path), line),
    }
}

fn unexpected(reason: &str, path: &str) -> BookError {
    invalid_content(
        &format!(
            "やねうら王テキスト定跡 (.db) として読めない（{}）。取得し直すか、別の定跡を開くこと",
            excerpt(reason)
        ),
        path,
    )
}

fn reread<R: BufRead + Seek>(reader: &mut R, number: u64) -> Option<String> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut raw = Vec::new();
    for _ in 1..=number {
        if !next_raw_line(reader, &mut raw).ok()? {
            return None;
        }
    }
    Some(line_text(&raw, number == 1))
}

fn next_raw_line<R: BufRead>(reader: &mut R, raw: &mut Vec<u8>) -> std::io::Result<bool> {
    raw.clear();
    loop {
        let mut chunk = Vec::new();
        let read = reader
            .by_ref()
            .take(MAX_LINE_BYTES as u64 + 1)
            .read_until(b'\n', &mut chunk)?;
        if read == 0 {
            return Ok(!raw.is_empty());
        }
        if raw.len() <= MAX_LINE_BYTES {
            raw.extend_from_slice(&chunk);
        }
        if chunk.ends_with(b"\n") {
            return Ok(true);
        }
    }
}

fn line_text(raw: &[u8], first_line: bool) -> String {
    const BOM: &[u8] = &[0xEF, 0xBB, 0xBF];

    let raw = if first_line {
        raw.strip_prefix(BOM).unwrap_or(raw)
    } else {
        raw
    };
    String::from_utf8_lossy(raw).trim().to_string()
}

#[cfg(test)]
mod tests {

    use super::*;
    use crate::book::error::format_size;
    use crate::book::yaneuraou_db::limits::MAX_FILE_BYTES;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

    const BYTES_PER_POSITION: u64 = 350;
    const BYTES_PER_MOVE: u64 = 160;

    fn parsed(text: &str) -> Result<ExpandedBook, BookError> {
        parse(
            std::io::Cursor::new(text.as_bytes()),
            "/books/a.db",
            text.len() as u64,
        )
    }

    #[test]
    fn a_reread_line_is_the_line_with_that_number() {
        let long_note = format!("# {}", "x".repeat(MAX_LINE_BYTES * 3));
        let text = format!("\u{feff}  first \r\n{long_note}\nthird\n");
        let mut reader = std::io::Cursor::new(text.as_bytes());

        assert_eq!(reread(&mut reader, 1).as_deref(), Some("first"));
        assert_eq!(reread(&mut reader, 3).as_deref(), Some("third"));
        assert_eq!(reread(&mut reader, 4), None);
    }

    #[test]
    fn a_broken_line_carries_its_line_number() {
        let text = format!(
            "#YANEURAOU-DB2016 1.00\n\
             sfen {HIRATE}\n\
             7g7f 3c3d 50 32 1\n\
             sfen これは局面ではない\n"
        );
        let err = parsed(&text).unwrap_err();
        assert!(err.message().contains("4行目"), "{}", err.message());
    }

    #[test]
    fn blank_lines_are_counted_in_the_reported_line_number() {
        let err = parsed("\n\n これは定跡ではない\n").unwrap_err();
        assert!(err.message().contains("3行目"), "{}", err.message());
    }

    #[test]
    fn a_long_line_is_cut_to_the_excerpt_budget() {
        let err = parsed(&"x".repeat(3000)).unwrap_err();
        let message = err.message();

        assert!(
            message.contains('…'),
            "打ち切りの跡が無い（引用を通っていない）: {message}"
        );
        assert!(
            message.chars().count() < 300,
            "len={} message={message}",
            message.chars().count(),
        );
    }

    #[test]
    fn text_that_is_not_a_move_is_rejected() {
        for garbage in [
            "ここに別のテキストが連結された",
            "<html><body>404 Not Found</body></html>",
            &"x".repeat(3000),
        ] {
            let text =
                format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f 3c3d 50 32 1\n{garbage}\n");
            let err = parsed(&text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "{garbage:.20}");
            let message = err.message();
            assert!(message.contains("4行目"), "{message}");
            assert!(message.contains("指し手として読めない"), "{message}");
            assert!(message.chars().count() < 300, "{message:.120}");
        }
    }

    #[test]
    fn a_truncated_file_is_caught_by_its_own_declared_count() {
        let text = format!(
            "#YANEURAOU-DB2016 1.00\n\
             # NOE:1250000\n\
             sfen {HIRATE}\n\
             7g7f 3c3d 50 32 1\n"
        );
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("1250000"), "{}", err.message());
        assert!(err.message().contains("取得し直す"), "{}", err.message());
    }

    #[test]
    fn a_book_one_position_short_of_its_declared_count_is_rejected() {
        let text = format!("#YANEURAOU-DB2016 1.00\n# NOE:2\nsfen {HIRATE}\n7g7f 3c3d 50 32 1\n");
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        let message = err.message();
        assert!(message.contains('2') && message.contains('1'), "{message}");
        assert!(message.contains("取得し直す"), "{message}");
    }

    #[test]
    fn a_book_without_positions_does_not_tell_the_user_to_download_it_again() {
        let err = parsed("#YANEURAOU-DB2016 1.00\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        let message = err.message();
        assert!(message.contains("局面が1つも"), "{message}");
        assert!(!message.contains("取得し直す"), "{message}");
        assert!(message.ends_with("こと"), "{message}");
    }

    #[test]
    fn a_line_before_any_position_reads_the_same_with_or_without_a_header() {
        for line in [
            "resign none 0 0 1",
            "7g7f 3c3d 50 32 1",
            "<!DOCTYPE html>",
            "これは定跡ではない",
        ] {
            let without = parsed(&format!("{line}\n")).unwrap_err();
            let with = parsed(&format!("#YANEURAOU-DB2016 1.00\n{line}\n")).unwrap_err();

            assert_eq!(without.code(), BookErrorCode::InvalidContent, "line={line}");
            assert_eq!(
                without.message().replace("1行目", ""),
                with.message().replace("2行目", ""),
                "line={line}"
            );
        }
    }

    #[test]
    fn the_line_carried_over_from_the_header_search_keeps_its_number() {
        let err = parsed("sfen これは局面ではない\n").unwrap_err();
        let message = err.message();

        assert!(message.contains("1行目"), "{message}");
    }

    #[test]
    fn a_header_does_not_change_how_much_was_read() {
        let body = format!("sfen {HIRATE}\n7g7f\n2g2f\n3g3f\n");
        let over = BYTES_PER_POSITION + 3 * BYTES_PER_MOVE - 1;

        let without = parse_limited(
            std::io::Cursor::new(body.as_bytes()),
            "/books/a.db",
            over,
            body.len() as u64,
        )
        .expect_err("上限を超えている");

        let with = format!("#YANEURAOU-DB2016 1.00\n{body}");
        let with = parse_limited(
            std::io::Cursor::new(with.as_bytes()),
            "/books/a.db",
            over,
            body.len() as u64,
        )
        .expect_err("上限を超えている");

        assert_eq!(without.message(), with.message());
    }

    #[test]
    fn a_declared_count_before_the_header_still_catches_a_truncated_file() {
        let text = format!("# NOE:1250000\n#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n");
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(
            err.message().contains("1250000"),
            "申告値を取り逃している: {}",
            err.message()
        );
    }

    #[test]
    fn a_line_before_the_first_position_is_explained_by_its_shape() {
        for (line, expected) in [
            ("7g7f none 50 32 1", "局面より先に指し手"),
            ("resign none 0 0 1", "局面より先に指し手"),
            ("ここに別のテキスト", "やねうら王テキスト定跡として読めない"),
            ("<!DOCTYPE html>", "やねうら王テキスト定跡として読めない"),
        ] {
            let text = format!("#YANEURAOU-DB2016 1.00\n{line}\n");
            let err = parsed(&text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "line={line}");
            let message = err.message();
            assert!(message.contains(expected), "line={line} message={message}");
            assert!(
                message.contains(line),
                "引用が無い: line={line} message={message}"
            );
        }
    }

    #[test]
    fn a_declared_count_after_the_first_position_is_remembered() {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n# NOE:1250000\n");
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(
            err.message().contains("1250000"),
            "申告値を取り逃している: {}",
            err.message()
        );
    }

    #[test]
    fn an_unreadable_byte_outside_a_note_is_reported_with_its_line_number() {
        let mut bytes =
            format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f none 50 32 1\n").into_bytes();
        bytes.extend_from_slice(&[0x80, b'\n']);

        let err = parse(std::io::Cursor::new(bytes), "/books/a.db", 0).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        let message = err.message();
        assert!(message.contains("4行目"), "{message}");
        assert!(message.contains("別の形式"), "{message}");
        assert!(message.contains("こと"), "{message}");
    }

    #[test]
    fn an_invisible_character_in_the_excerpt_is_shown() {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n8c8d\tnone\t1\t1\t1\n");
        let err = parsed(&text).unwrap_err();
        let message = err.message();

        assert!(message.contains("指し手として読めない"), "{message}");
        assert!(
            !message.contains('\t'),
            "タブがそのまま出ている（壊れて見えない）: {message}"
        );
        assert!(
            message.contains('\u{2423}'),
            "置き換えの跡が無い: {message}"
        );
    }

    #[test]
    fn every_failure_ends_with_something_the_user_can_do() {
        let long_move = "x".repeat(3000);
        let cases: [(&str, String); 7] = [
            ("空", String::new()),
            ("注記だけ", "# a\n".to_string()),
            ("定跡ではない", "これは定跡ではない\n".to_string()),
            ("局面より先に指し手", "7g7f 3c3d 50 32 1\n".to_string()),
            (
                "指し手として読めない",
                format!("sfen {HIRATE}\n{long_move}\n"),
            ),
            ("申告との不一致", format!("# NOE:2\nsfen {HIRATE}\n7g7f\n")),
            ("局面行が読めない", format!("sfen {HIRATE} moves 7g7f\n")),
        ];

        for (name, text) in cases {
            let err = parsed(&text).unwrap_err();
            let message = err.message();
            assert!(
                message.ends_with("こと"),
                "{name}: 次に何をすればよいかで終わっていない: {message}"
            );
        }
    }

    #[test]
    fn a_declared_count_of_zero_does_not_bypass_the_empty_check() {
        let err = parsed("#YANEURAOU-DB2016 1.00\n# NOE:0\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("局面が1つも"), "{}", err.message());
    }

    #[test]
    fn a_declared_count_still_catches_a_truncated_file() {
        for tail in ["", "\n"] {
            let text = format!(
                "#YANEURAOU-DB2016 1.00\n# NOE:1250000\nsfen {HIRATE}\n7g7f none 50 32 1{tail}"
            );
            let err = parsed(&text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "tail={tail:?}");
            assert!(err.message().contains("1250000"), "{}", err.message());
        }
    }

    #[test]
    fn a_line_longer_than_the_limit_is_rejected() {
        let text = format!("#YANEURAOU-DB2016 1.00\n{}", "x".repeat(MAX_LINE_BYTES + 1));
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("長すぎる"), "{}", err.message());
        assert!(err.message().contains("4.1KB"), "{}", err.message());
        assert!(err.message().contains("こと"), "{}", err.message());
    }

    #[test]
    fn a_book_that_expands_past_the_limit_is_refused() {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n2g2f\n3g3f\n");
        let err = parse_limited(
            std::io::Cursor::new(text.as_bytes()),
            "/books/a.db",
            BYTES_PER_POSITION + 3 * BYTES_PER_MOVE - 1,
            text.len() as u64,
        )
        .expect_err("上限を超えている");

        assert_eq!(err.code(), BookErrorCode::TooLarge);
        assert!(err.message().contains("こと"), "{}", err.message());
    }

    #[test]
    fn the_limit_message_names_how_far_it_got_not_the_limit() {
        let mut text = String::from("#YANEURAOU-DB2016 1.00\n");
        for rank in 0..9 {
            let run = |n: usize| if n == 0 { String::new() } else { n.to_string() };
            text.push_str(&format!(
                "sfen 4k4/9/9/9/9/9/9/9/{}K{} b - 1\n",
                run(rank),
                run(8 - rank)
            ));
        }

        let err = parse_limited(
            std::io::Cursor::new(text.as_bytes()),
            "/books/a.db",
            1000,
            20_000_000,
        )
        .expect_err("上限を超えている");

        let message = err.message();
        assert!(message.contains("メモリに収まらない"), "{message}");
        assert!(
            message.contains("20.0MB"),
            "ファイルの大きさが無い: {message}"
        );
        assert!(
            !message.contains(&format_size(1000)),
            "上限を出している（本番ではファイルより大きいので矛盾して見える）: {message}"
        );
        assert!(!message.contains("0.0KB"), "読めた量が 0 のまま: {message}");
    }

    #[test]
    fn rejects_a_file_that_is_not_a_yaneuraou_book() {
        let err = parsed("これは定跡ではない\n7g7f\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/a.db"));
        assert!(err.message().contains("こと"), "{}", err.message());
    }

    #[test]
    fn a_file_without_positions_says_so_whether_or_not_it_is_empty() {
        for text in ["", "# a\n// b\n", "#YANEURAOU-DB2016 1.00\n# a\n"] {
            let err = parsed(text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "text={text:?}");
            let message = err.message();
            assert!(message.contains("局面が1つも"), "text={text:?} {message}");
            assert!(!message.contains("空"), "text={text:?} {message}");
        }
    }

    #[test]
    fn a_declared_count_without_positions_depends_on_the_header() {
        let long_comment = format!("# {}\n", "x".repeat(MAX_LINE_BYTES * 2));
        for (text, truncated) in [
            ("# NOE:3\n".to_string(), false),
            ("# a\n# NOE:3\n// b\n".to_string(), false),
            ("#YANEURAOU-DB2016 1.00\n# NOE:3\n".to_string(), true),
            ("# NOE:3\n#YANEURAOU-DB2016 1.00\n".to_string(), true),
            (
                "\u{feff}#YANEURAOU-DB2016 1.00\r\n# NOE:3\r\n".to_string(),
                true,
            ),
            (
                format!("{long_comment}# NOE:3\n#YANEURAOU-DB2016 1.00"),
                true,
            ),
        ] {
            let message = parsed(&text).unwrap_err().message().to_string();
            if truncated {
                assert!(
                    message.contains("3 局面と書かれているが 0 局面"),
                    "text={text:.40?} {message}"
                );
            } else {
                assert!(
                    message.contains("局面が1つも"),
                    "text={text:.40?} {message}"
                );
            }
        }
    }

    #[test]
    fn rejects_moves_before_any_position() {
        let err = parsed("#YANEURAOU-DB2016 1.00\n7g7f 3c3d 50 32 1\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("2行目"), "{}", err.message());
    }

    #[test]
    fn a_broken_position_line_is_reported_as_broken_content() {
        let text = "#YANEURAOU-DB2016 1.00\nsfen これは局面ではない\n7g7f\n";
        let err = parsed(text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/a.db"));
        assert!(
            err.message().contains("取得し直す"),
            "取得し直す導線が無い: {}",
            err.message()
        );
        assert!(
            !err.message().contains("盤面を操作し直"),
            "利用者の操作の誤りとして案内している: {}",
            err.message()
        );
    }

    #[test]
    fn sizes_are_shown_in_the_same_unit_as_the_file_manager() {
        assert_eq!(format_size(1_000_000), "1.0MB");
        assert_eq!(format_size(493_157_464), "493.2MB");
        assert_eq!(format_size(4096), "4.1KB");
        assert_eq!(format_size(MAX_FILE_BYTES), "2.1GB");
    }
}
