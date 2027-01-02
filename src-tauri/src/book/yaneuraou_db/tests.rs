use super::*;
use std::io::Cursor;

use crate::book::error::BookErrorCode;
use crate::book::fixtures::HIRATE;
use crate::book::text::format_size;

const BYTES_PER_POSITION: u64 = 350;
const BYTES_PER_MOVE: u64 = 160;

fn parsed(text: &str) -> Result<ExpandedBook, BookError> {
    expand(Cursor::new(text.as_bytes()), text.len() as u64, &LIMITS)
}

/// 展開後の見積もりの上限を `max_expanded_bytes` にして、`text` を読み取る。
fn parsed_up_to(
    text: &str,
    max_expanded_bytes: u64,
    file_size: u64,
) -> Result<ExpandedBook, BookError> {
    let limits = DbLimits {
        max_expanded_bytes,
        ..LIMITS
    };
    expand(Cursor::new(text.as_bytes()), file_size, &limits)
}

#[test]
fn a_reread_line_is_the_line_with_that_number() {
    let long_note = format!("# {}", "x".repeat(LIMITS.max_line_bytes * 3));
    let text = format!("\u{feff}  first \r\n{long_note}\nthird\n");
    let mut source = DbSource {
        reader: Cursor::new(text.as_bytes()),
        file_size: 0,
        max_line_bytes: LIMITS.max_line_bytes,
    };

    assert_eq!(source.line(1).as_deref(), Some("first"));
    assert_eq!(source.line(3).as_deref(), Some("third"));
    assert_eq!(source.line(4), None);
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
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f 3c3d 50 32 1\n{garbage}\n");
        let err = parsed(&text).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent, "{garbage:.20}");
        let message = err.message();
        assert!(message.contains("4行目"), "{message}");
        assert!(message.contains("指し手として読み込めません"), "{message}");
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
    assert!(
        err.message().contains("ダウンロードし直す"),
        "{}",
        err.message()
    );
}

#[test]
fn a_book_one_position_short_of_its_declared_count_is_rejected() {
    let text = format!("#YANEURAOU-DB2016 1.00\n# NOE:2\nsfen {HIRATE}\n7g7f 3c3d 50 32 1\n");
    let err = parsed(&text).unwrap_err();

    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    let message = err.message();
    assert!(message.contains('2') && message.contains('1'), "{message}");
    assert!(message.contains("ダウンロードし直す"), "{message}");
}

#[test]
fn a_book_without_positions_does_not_tell_the_user_to_download_it_again() {
    let err = parsed("#YANEURAOU-DB2016 1.00\n").unwrap_err();
    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    let message = err.message();
    assert!(message.contains("局面が1つも"), "{message}");
    assert!(!message.contains("ダウンロードし直す"), "{message}");
    assert!(message.ends_with("ください。"), "{message}");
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

    let without = parsed_up_to(&body, over, body.len() as u64).expect_err("上限を超えている");

    let with = format!("#YANEURAOU-DB2016 1.00\n{body}");
    let with = parsed_up_to(&with, over, body.len() as u64).expect_err("上限を超えている");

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
        (
            "ここに別のテキスト",
            "やねうら王テキスト定跡として読み込めません",
        ),
        (
            "<!DOCTYPE html>",
            "やねうら王テキスト定跡として読み込めません",
        ),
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

    let err = expand(Cursor::new(bytes), 0, &LIMITS).unwrap_err();
    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    let message = err.message();
    assert!(message.contains("4行目"), "{message}");
    assert!(message.contains("別の形式"), "{message}");
    assert!(message.contains("ください"), "{message}");
}

#[test]
fn an_invisible_character_in_the_excerpt_is_shown() {
    let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n8c8d\tnone\t1\t1\t1\n");
    let err = parsed(&text).unwrap_err();
    let message = err.message();

    assert!(message.contains("指し手として読み込めません"), "{message}");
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
            "指し手として読み込めません",
            format!("sfen {HIRATE}\n{long_move}\n"),
        ),
        ("申告との不一致", format!("# NOE:2\nsfen {HIRATE}\n7g7f\n")),
        ("局面行が読めない", format!("sfen {HIRATE} moves 7g7f\n")),
    ];

    for (name, text) in cases {
        let err = parsed(&text).unwrap_err();
        let message = err.message();
        assert!(
            message.ends_with("ください。"),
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
    let text = format!(
        "#YANEURAOU-DB2016 1.00\n{}",
        "x".repeat(LIMITS.max_line_bytes + 1)
    );
    let err = parsed(&text).unwrap_err();

    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    assert!(err.message().contains("長すぎます"), "{}", err.message());
    assert!(err.message().contains("4.1KB"), "{}", err.message());
    assert!(err.message().contains("ください"), "{}", err.message());
}

#[test]
fn a_book_that_expands_past_the_limit_is_refused() {
    let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n2g2f\n3g3f\n");
    let err = parsed_up_to(
        &text,
        BYTES_PER_POSITION + 3 * BYTES_PER_MOVE - 1,
        text.len() as u64,
    )
    .expect_err("上限を超えている");

    assert_eq!(err.code(), BookErrorCode::TooLarge);
    assert!(err.message().contains("ください"), "{}", err.message());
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

    let err = parsed_up_to(&text, 1000, 20_000_000).expect_err("上限を超えている");

    let message = err.message();
    assert!(message.contains("メモリに収まりません"), "{message}");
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
    assert!(err.message().contains("ください"), "{}", err.message());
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
    let long_comment = format!("# {}\n", "x".repeat(LIMITS.max_line_bytes * 2));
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
                message.contains("3 局面と記載されていますが、0 局面"),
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
    assert!(
        err.message().contains("ダウンロードし直す"),
        "取得し直す導線が無い: {}",
        err.message()
    );
    assert!(
        !err.message().contains("局面を動かしても"),
        "利用者の操作の誤りとして案内している: {}",
        err.message()
    );
}

#[test]
fn a_broken_position_line_is_explained_like_a_position_from_the_screen() {
    let text = format!("sfen {HIRATE}\n7g7f\nsfen 4k4/9/4K4 b - 1\n");
    let err = parsed(&text).unwrap_err();

    assert_eq!(
        err.message(),
        "3行目: 定跡ファイルに読み込めない行があります（盤面が9段ではありません（3段）: \
         4k4/9/4K4 b - 1）。ダウンロードし直すか、別の定跡を開いてください。"
    );
}

#[test]
fn only_the_word_in_the_place_of_a_move_is_quoted() {
    let text = format!("sfen {HIRATE}\nこれは 指し手 ではない\n");
    let err = parsed(&text).unwrap_err();
    assert!(err.message().contains("（これは）"), "{}", err.message());
}
