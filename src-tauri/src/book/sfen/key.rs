//! 局面の文字列の検査と、`oxshogi_book::BookKey` への変換。読み取れない理由の文の作成を隠蔽する。

use super::board::normalize_board;
use super::counts::PieceCounts;
use super::hands::normalize_hands;
use crate::book::error::{excerpt, truncate_for_message, BookError, BookErrorCode};
use oxshogi_book::BookKey;

/// フロントエンドが渡した局面を、定跡のキーに変換する。手数だけが異なる局面は、同じキーになる。
///
/// 空の升と持ち駒の表記の違いは正規化する。`position` と `sfen` は無視する。`startpos` は平手の開始局面である。
///
/// # エラー
///
/// 読み取れない局面と、`moves` を含む文字列は `InvalidSfen` を返す。`message` は、利用者が次に実行する操作を含む。
pub(crate) fn to_book_key(input: &str) -> Result<BookKey, BookError> {
    book_key_or_reason(input).map_err(|reason| {
        BookError::new(
            BookErrorCode::InvalidSfen,
            format!("{reason}（{}）。{SFEN_RECOVERY}", excerpt(input)),
        )
    })
}

const SFEN_RECOVERY: &str =
    "この局面では定跡を引けない。盤面を操作し直しても直らなければ不具合として報告すること";

fn book_key_or_reason(input: &str) -> Result<BookKey, String> {
    let invalid = truncate_for_message;

    if measured_len(input) > MAX_INPUT_CHARS {
        return Err(invalid("局面として長すぎる"));
    }

    let reject_rest = |tokens: &mut dyn Iterator<Item = &str>| -> Result<(), String> {
        match tokens.next() {
            None => Ok(()),
            Some("moves") => Err(invalid(MOVES_IN_SFEN)),
            Some(extra) => Err(invalid(&format!(
                "局面の後ろに余分なトークン {extra} がある"
            ))),
        }
    };

    let mut tokens = input.split_whitespace().peekable();

    if tokens.peek() == Some(&"position") {
        tokens.next();
    }

    if tokens.peek() == Some(&"startpos") {
        tokens.next();
        reject_rest(&mut tokens)?;
        return oxshogi_key("startpos");
    }

    if tokens.peek() == Some(&"sfen") {
        tokens.next();
    }

    let board = tokens.next().ok_or_else(|| invalid("局面が空"))?;
    let side = tokens.next().ok_or_else(|| invalid("手番が無い"))?;
    let hands = tokens.next().ok_or_else(|| invalid("持駒が無い"))?;

    if side != "b" && side != "w" {
        return Err(invalid("手番が b でも w でもない"));
    }

    if let Some(ply) = tokens.next() {
        if ply == "moves" {
            return Err(invalid(MOVES_IN_SFEN));
        }
        let canonical_ply = !ply.is_empty()
            && ply.chars().all(|c| c.is_ascii_digit())
            && (ply == "0" || !ply.starts_with('0'));
        if !canonical_ply {
            return Err(invalid(&format!("手数の綴りが数値でない: {ply}")));
        }
        if ply.parse::<u32>().is_err() {
            return Err(invalid(&format!("手数が大きすぎる: {ply}")));
        }
        reject_rest(&mut tokens)?;
    }

    let mut counts = PieceCounts::default();
    let board = normalize_board(board, &mut counts).map_err(|reason| invalid(&reason))?;
    let hands = normalize_hands(hands, &mut counts).map_err(|reason| invalid(&reason))?;
    counts.validate().map_err(|reason| invalid(&reason))?;

    oxshogi_key(&format!("{board} {side} {hands}"))
}

fn oxshogi_key(checked: &str) -> Result<BookKey, String> {
    checked
        .parse()
        .map_err(|_| truncate_for_message("局面として読めない"))
}

const MOVES_IN_SFEN: &str = "局面の後ろに指し手列が付いている";

/// 定跡のファイルに記載されている局面を、定跡のキーに変換する。受け付ける局面は [`to_book_key`] と同じである。
///
/// # エラー
///
/// 読み取れない局面は、ファイルの破損として、`path` を設定した `InvalidContent` を返す。行番号は含めない。
pub(crate) fn to_book_key_in_file(line: &str, path: &str) -> Result<BookKey, BookError> {
    book_key_or_reason(line).map_err(|reason| {
        BookError::new(
            BookErrorCode::InvalidContent,
            format!(
                "定跡ファイルに読めない行がある（{reason}: {}）。取得し直すか、別の定跡を開くこと",
                excerpt(line)
            ),
        )
        .with_path(path)
    })
}

fn measured_len(input: &str) -> usize {
    input
        .split_whitespace()
        .map(|token| token.chars().count() + 1)
        .sum()
}

const MAX_INPUT_CHARS: usize = 256;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::book::sfen::counts::hand_count::HandCount;

    fn key(input: &str) -> String {
        to_book_key(input).unwrap().as_str().to_string()
    }

    const HIRATE_BOOK_KEY: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";

    const HIRATE_SFEN: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

    #[test]
    fn a_broken_line_in_a_file_is_reported_as_broken_content() {
        let err = to_book_key_in_file("壊れた行", "/books/a.db").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/a.db"));
        assert!(
            err.message().contains("定跡ファイル"),
            "message={}",
            err.message()
        );
        assert!(
            err.message().contains("取得し直す"),
            "message={}",
            err.message()
        );
    }

    #[test]
    fn a_position_that_is_too_long_is_rejected_before_building_the_reason() {
        let huge = "x".repeat(100_000);

        for input in [huge.clone(), format!("{HIRATE_SFEN} {huge}")] {
            let err = to_book_key(&input).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen);
            assert!(
                err.message().contains("長すぎる"),
                "message={}",
                err.message()
            );
        }
    }

    #[test]
    fn an_unreadable_position_tells_the_user_what_to_do_next() {
        let inputs = [
            String::new(),
            "lnsgkgsnl".to_string(),
            format!("{BARE_BOARD} x - 1"),
            format!("{BARE_BOARD} b - 1 moves 7g7f"),
        ];

        for input in inputs {
            let err = to_book_key(&input).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "input={input:?}");
            assert!(
                err.message().contains("盤面を操作し直"),
                "input={input:?} message={}",
                err.message()
            );
        }
    }

    #[test]
    fn a_broken_line_in_a_book_does_not_ask_the_user_to_move_the_board() {
        let err = to_book_key_in_file("lnsgkgsnl", "/books/a.db").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(
            !err.message().contains("盤面を操作し直"),
            "message={}",
            err.message()
        );
        assert!(
            err.message().contains("取得し直す"),
            "message={}",
            err.message()
        );
    }

    #[test]
    fn a_reason_does_not_carry_a_recovery_step() {
        let broken = [
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1 moves 7g7f",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - x",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL x - 1",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b K 1",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1 x",
        ];
        for sfen in broken {
            let reason = book_key_or_reason(sfen).expect_err("読めないはず");
            assert!(
                !reason.contains("こと"),
                "理由文に復帰操作が入っている: {reason}"
            );
        }
    }

    #[test]
    fn a_long_token_is_truncated_in_the_reason() {
        const LOG_BUDGET_CHARS: usize = 512;

        let long_token = "x".repeat(150);
        let long_digits = "9".repeat(150);

        let inputs = [
            (
                format!("{BARE_BOARD} b - {long_token}"),
                "手数の綴りが数値でない",
            ),
            (
                format!("{BARE_BOARD} b - {long_digits}"),
                "手数が大きすぎる",
            ),
            (format!("{BARE_BOARD} b - 1 {long_token}"), "余分なトークン"),
            (
                format!("{BARE_BOARD} b {long_digits}P 1"),
                "持駒の枚数が範囲外",
            ),
            (
                format!("{BARE_BOARD} b {}1P 1", "0".repeat(149)),
                "持駒の枚数に先頭ゼロがある",
            ),
        ];

        for (input, reason) in inputs {
            assert!(
                measured_len(&input) <= MAX_INPUT_CHARS,
                "入口の検査に落ちてしまう: len={}",
                measured_len(&input)
            );

            for message in [
                to_book_key(&input).unwrap_err().message(),
                to_book_key_in_file(&input, "/books/a.db")
                    .unwrap_err()
                    .message(),
            ] {
                assert!(
                    message.contains(reason),
                    "狙った分岐に落ちていない（期待 {reason}）: {message}"
                );
                assert!(
                    message.chars().count() <= LOG_BUDGET_CHARS,
                    "len={}",
                    message.chars().count()
                );

                assert_eq!(
                    message.matches('…').count(),
                    2,
                    "理由文と引用の両方が打ち切られていない: {message}"
                );
            }
        }
    }

    const LONGEST_VALID_INPUT_CHARS: usize = 194;

    const _: () = assert!(MAX_INPUT_CHARS >= LONGEST_VALID_INPUT_CHARS);

    #[test]
    fn a_maximally_spelled_board_is_accepted() {
        let board = concat!(
            "111111111/",
            "111111111/",
            "111111111/",
            "111111111/",
            "1K1k11111/",
            "111111111/",
            "111111111/",
            "111111111/",
            "111111111",
        );
        let hands = concat!(
            "1R1R1B1B",
            "1G1G1G1G",
            "1S1S1S1S",
            "1N1N1N1N",
            "1L1L1L1L",
            "1P1P1P1P1P1P1P1P1P1P1P1P1P1P1P1P1P1P",
        );
        let input = format!("position sfen {board} b {hands} 4294967295");

        assert_eq!(measured_len(&input), LONGEST_VALID_INPUT_CHARS);
        assert!(to_book_key(&input).is_ok(), "{:?}", to_book_key(&input));
    }

    #[test]
    fn extra_whitespace_does_not_make_a_position_too_long() {
        let gap = " ".repeat(100);
        let padded = format!("{gap}position{gap}sfen{gap}{BARE_BOARD}{gap}b{gap}-{gap}1{gap}");
        assert!(
            padded.chars().count() > MAX_INPUT_CHARS,
            "生の長さが上限を超えていないと、この性質を試せていない"
        );
        assert_eq!(key(&padded), key(&format!("{BARE_BOARD} b - 1")));
    }

    #[test]
    fn drops_the_move_number() {
        assert_eq!(key(HIRATE_SFEN), HIRATE_BOOK_KEY);
    }

    #[test]
    fn same_position_with_different_move_number_maps_to_one_key() {
        let early = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
        let late = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 40";
        assert_eq!(key(early), key(late));
    }

    #[test]
    fn accepts_a_missing_move_number() {
        let without_ply = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";
        assert_eq!(key(without_ply), HIRATE_BOOK_KEY);
    }

    #[test]
    fn strips_the_usi_prefixes() {
        for prefix in ["sfen ", "position sfen "] {
            let input = format!("{prefix}{HIRATE_SFEN}");
            assert_eq!(key(&input), HIRATE_BOOK_KEY, "prefix={prefix}");
        }
    }

    #[test]
    fn expands_startpos() {
        for input in ["startpos", "position startpos", "  startpos  "] {
            assert_eq!(key(input), HIRATE_BOOK_KEY, "input={input}");
        }
    }

    #[test]
    fn rejects_a_position_with_moves() {
        for input in [
            "position startpos moves 7g7f",
            "startpos moves 7g7f 3c3d",
            &format!("position sfen {HIRATE_SFEN} moves 7g7f"),
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - moves 7g7f",
        ] {
            let err = to_book_key(input).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "input={input:?}");
            assert!(
                err.message().contains("指し手列"),
                "message={:?} input={input:?}",
                err.message()
            );
        }
    }

    #[test]
    fn rejects_trailing_tokens_after_the_position() {
        for input in ["startpos extra", &format!("{HIRATE_SFEN} extra")] {
            let err = to_book_key(input).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "input={input:?}");
        }
    }

    #[test]
    fn rejects_a_non_numeric_move_number() {
        let err = to_book_key("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - x")
            .unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen);
    }

    #[test]
    fn keeps_the_hand_field() {
        assert!(key(&bare_with_hands("P2p")).ends_with(" b P2p"));
    }

    const BARE_BOARD: &str = "4k4/9/9/9/9/9/9/9/4K4";

    fn bare_with_hands(hands: &str) -> String {
        format!("{BARE_BOARD} b {hands} 1")
    }

    #[test]
    fn hand_spelling_does_not_change_the_key() {
        let canonical = key(&bare_with_hands("2P2p"));
        for spelling in ["2p2P", "PP2p", "2Ppp", "pp2P"] {
            assert_eq!(
                key(&bare_with_hands(spelling)),
                canonical,
                "spelling={spelling}"
            );
        }
    }

    #[test]
    fn hands_are_written_in_a_fixed_order() {
        let folded = key(&bare_with_hands("pLbR"));
        assert!(folded.ends_with(" b RLbp"), "folded={folded}");
    }

    #[test]
    fn rejects_spellings_that_would_unbound_the_length() {
        for hands in ["01P", "018P", "001P"] {
            let err = to_book_key(&bare_with_hands(hands)).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "hands={hands}");
            assert!(
                err.message().contains("先頭ゼロ"),
                "hands={hands} message={}",
                err.message()
            );
        }

        for ply in ["01", "0001", "+1", "+0001"] {
            let err = to_book_key(&format!("{BARE_BOARD} b - {ply}")).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "ply={ply}");
            assert!(
                err.message().contains("綴りが数値でない"),
                "ply={ply} message={}",
                err.message()
            );
        }
    }

    #[test]
    fn an_explicit_count_of_one_is_accepted() {
        assert_eq!(key(&bare_with_hands("1P")), key(&bare_with_hands("P")));
        assert_eq!(key(&bare_with_hands("1P1p")), key(&bare_with_hands("Pp")));
    }

    #[test]
    fn rejects_a_broken_hand_field() {
        for hands in ["0P", "19P", "2", "-P", "P-", "+P", "x"] {
            let err = to_book_key(&bare_with_hands(hands)).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "hands={hands}");
        }
    }

    #[test]
    fn a_king_cannot_be_in_hand() {
        for hands in ["K", "k"] {
            let err = to_book_key(&format!("9/9/9/9/9/9/9/9/9 b {hands} 1")).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "hands={hands}");
            assert!(
                err.message().contains("持駒にできない文字"),
                "hands={hands} message={}",
                err.message()
            );
        }
    }

    #[test]
    fn rejects_a_broken_board() {
        for board in [
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNLL",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/8",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNX",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSN+",
        ] {
            let err = to_book_key(&format!("{board} b - 1")).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "board={board}");
        }
    }

    #[test]
    fn gold_and_king_cannot_be_promoted() {
        for board in ["4k4/9/9/9/9/9/9/9/3+GK4", "4k4/9/9/9/9/9/9/9/3+KG4"] {
            let err = to_book_key(&format!("{board} b - 1")).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "board={board}");
            assert!(
                err.message().contains("成れない駒"),
                "board={board} message={}",
                err.message()
            );
        }
    }

    #[test]
    fn rejects_more_pieces_than_the_set_holds() {
        for hands in ["18P1P", "9P9P1P", "3R", "3r", "2R1r", "5G"] {
            let err = to_book_key(&bare_with_hands(hands)).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "hands={hands}");
        }

        let err = to_book_key("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b P 1")
            .unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen);

        for board in [
            "KKKKKKKKK/9/9/9/9/9/9/9/9",
            "3kk4/9/9/9/9/9/9/9/9",
            "PPPPPPPPP/PPPPPPPPP/PPPPPPPPP/PPPPPPPPP/PPPPPPPPP/PPPPPPPPP/PPPPPPPPP/PPPPPPPPP/PPPPPPPPP",
        ] {
            let err = to_book_key(&format!("{board} b - 1")).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "board={board}");
        }
    }

    #[test]
    fn hand_count_parse_rejects_values_outside_one_token() {
        assert_eq!(HandCount::parse("").unwrap().get(), 1);
        assert_eq!(HandCount::parse("18").unwrap().get(), 18);

        for digits in ["0", "19", "4294967295", "99999999999"] {
            let err = HandCount::parse(digits).unwrap_err();
            assert!(err.contains("範囲外"), "digits={digits} err={err}");
        }
    }

    #[test]
    fn a_huge_hand_count_is_rejected() {
        for hands in ["19P", "4294967295P", "99999999999P"] {
            let err = to_book_key(&bare_with_hands(hands)).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "hands={hands}");
        }
    }

    #[test]
    fn an_empty_square_run_has_one_spelling() {
        let split = key("4k22/9/9/9/9/9/9/9/4K4 b - 1");
        let folded = key("4k4/9/9/9/9/9/9/9/4K4 b - 1");
        assert_eq!(split, folded);
        assert!(folded.starts_with("4k4/"), "folded={folded}");

        assert_eq!(
            key("4k4/45/9/9/9/9/9/9/4K4 b - 1"),
            key("4k4/9/9/9/9/9/9/9/4K4 b - 1")
        );
    }

    #[test]
    fn a_key_is_stable_when_normalized_again() {
        for input in [
            HIRATE_SFEN,
            "startpos",
            "4k22/9/9/9/9/9/9/9/4K4 b - 1",
            &bare_with_hands("pLbR"),
            &bare_with_hands("18P"),
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5+R1/LNSGKGSNL w - 40",
        ] {
            let once = to_book_key(input).unwrap();
            let twice = to_book_key(once.as_str()).unwrap();
            assert_eq!(once, twice, "input={input}");
        }
    }

    #[test]
    fn accepts_promoted_pieces_on_the_board() {
        let board = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5+R1/LNSGKGSNL";
        assert!(to_book_key(&format!("{board} b - 1")).is_ok());
    }

    #[test]
    fn rejects_input_that_is_not_a_position() {
        let cases = [
            ("", "局面が空"),
            ("   ", "局面が空"),
            ("sfen", "局面が空"),
            ("lnsgkgsnl", "手番が無い"),
            ("sfen lnsgkgsnl", "手番が無い"),
            ("lnsgkgsnl b", "持駒が無い"),
            ("lnsgkgsnl x - 1", "手番が b でも w でもない"),
        ];

        for (input, reason) in cases {
            let err = to_book_key(input).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidSfen, "input={input:?}");
            assert!(
                err.message().contains(reason),
                "input={input:?} message={}",
                err.message()
            );
        }
    }
}
