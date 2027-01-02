use super::*;
use crate::book::fixtures::HIRATE;

fn key(input: &str) -> String {
    to_book_key(input).unwrap().as_str().to_string()
}

const HIRATE_BOOK_KEY: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";

#[test]
fn a_broken_line_in_a_file_is_reported_as_broken_content() {
    let err = to_book_key_in_file("壊れた行").unwrap_err();
    assert_eq!(err.code(), BookErrorCode::InvalidContent);
    assert!(
        !err.message().contains("局面を動かしても"),
        "message={}",
        err.message()
    );
    assert!(
        err.message().contains("定跡ファイル"),
        "message={}",
        err.message()
    );
    assert!(
        err.message().contains("ダウンロードし直す"),
        "message={}",
        err.message()
    );
}

#[test]
fn a_position_that_is_too_long_is_rejected_before_building_the_reason() {
    let huge = "x".repeat(100_000);

    for input in [huge.clone(), format!("{HIRATE} {huge}")] {
        let err = to_book_key(&input).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen);
        assert!(
            err.message().contains("長すぎます"),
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
            err.message().contains("局面を動かしても") && err.message().ends_with("ください。"),
            "input={input:?} message={}",
            err.message()
        );
    }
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
            !reason.contains("ください"),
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
            "手数が数値ではありません",
        ),
        (
            format!("{BARE_BOARD} b - {long_digits}"),
            "手数が大きすぎます",
        ),
        (format!("{BARE_BOARD} b - 1 {long_token}"), "余分な文字"),
        (
            format!("{BARE_BOARD} b {long_digits}P 1"),
            "持ち駒の枚数が範囲外です",
        ),
        (
            format!("{BARE_BOARD} b {}1P 1", "0".repeat(149)),
            "持ち駒の枚数に先頭のゼロがあります",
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
            to_book_key_in_file(&input).unwrap_err().message(),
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
    assert_eq!(key(HIRATE), HIRATE_BOOK_KEY);
}

#[test]
fn accepts_a_missing_move_number() {
    let without_ply = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";
    assert_eq!(key(without_ply), HIRATE_BOOK_KEY);
}

#[test]
fn strips_the_usi_prefixes() {
    for prefix in ["sfen ", "position sfen "] {
        let input = format!("{prefix}{HIRATE}");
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
        &format!("position sfen {HIRATE} moves 7g7f"),
        "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - moves 7g7f",
    ] {
        let err = to_book_key(input).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen, "input={input:?}");
        assert!(
            err.message().contains("指し手が続いています"),
            "message={:?} input={input:?}",
            err.message()
        );
    }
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
            err.message().contains("先頭のゼロ"),
            "hands={hands} message={}",
            err.message()
        );
    }

    for ply in ["01", "0001", "+1", "+0001"] {
        let err = to_book_key(&format!("{BARE_BOARD} b - {ply}")).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen, "ply={ply}");
        assert!(
            err.message().contains("手数が数値ではありません"),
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
            err.message().contains("持ち駒にできない文字"),
            "hands={hands} message={}",
            err.message()
        );
    }
}

#[test]
fn rejects_a_broken_board() {
    for (last_rank, reason) in [
        ("", "盤面が9段ではありません（8段）"),
        ("/LNSGKGSNL/9", "盤面が9段ではありません（10段）"),
        ("/LNSGKGSNLL", "9段目の列数が9ではありません（10）"),
        ("/8", "9段目の列数が9ではありません（8）"),
        ("/LNSGKGSNX", "9段目に駒でない文字 X があります"),
        ("/LNSGKGSN+", "9段目の + の後ろに駒がありません"),
    ] {
        let input = format!("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1{last_rank} b - 1");
        let err = to_book_key(&input).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen, "{input}");
        assert!(err.message().contains(reason), "{}", err.message());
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
    let nine_ranks = |rank: &str| [rank; 9].join("/");
    for (input, reason) in [
        (bare_with_hands("18P1P"), "P が19枚あります（最大18枚）"),
        (bare_with_hands("9P9P1P"), "P が19枚あります（最大18枚）"),
        (bare_with_hands("3R"), "R が3枚あります（最大2枚）"),
        (bare_with_hands("3r"), "R が3枚あります（最大2枚）"),
        (bare_with_hands("2R1r"), "R が3枚あります（最大2枚）"),
        (bare_with_hands("5G"), "G が5枚あります（最大4枚）"),
        (HIRATE.replace("b -", "b P"), "P が19枚あります（最大18枚）"),
        (
            "KKKKKKKKK/9/9/9/9/9/9/9/9 b - 1".to_string(),
            "K が9枚あります（最大2枚）",
        ),
        (
            "3kk4/9/9/9/9/9/9/9/9 b - 1".to_string(),
            "同じ側に玉が2枚以上あります",
        ),
        (
            format!("{} b - 1", nine_ranks("PPPPPPPPP")),
            "P が81枚あります（最大18枚）",
        ),
    ] {
        let err = to_book_key(&input).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen, "{input}");
        assert!(err.message().contains(reason), "{}", err.message());
    }
}

#[test]
fn a_hand_count_rejects_values_outside_one_token() {
    assert_eq!(hand_count("").unwrap(), 1);
    assert_eq!(hand_count("18").unwrap(), 18);

    for digits in ["0", "19", "4294967295", "99999999999"] {
        let err = hand_count(digits).unwrap_err();
        assert!(err.contains("範囲外"), "digits={digits} err={err}");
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
        HIRATE,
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
        ("", "局面が空です"),
        ("   ", "局面が空です"),
        ("sfen", "局面が空です"),
        ("lnsgkgsnl", "手番がありません"),
        ("sfen lnsgkgsnl", "手番がありません"),
        ("lnsgkgsnl b", "持ち駒がありません"),
        ("lnsgkgsnl x - 1", "手番が b でも w でもありません"),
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

#[test]
fn rejects_what_follows_the_position() {
    for (rest, reason) in [
        ("1 2", "余分な文字 2"),
        ("abc", "手数が数値ではありません: abc"),
        ("4294967296", "手数が大きすぎます: 4294967296"),
    ] {
        let err = to_book_key(&format!("{BARE_BOARD} b - {rest}")).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidSfen, "{rest}");
        assert!(err.message().contains(reason), "{}", err.message());
    }

    let err = to_book_key("startpos abc").unwrap_err();
    assert_eq!(err.code(), BookErrorCode::InvalidSfen);
    assert!(
        err.message().contains("余分な文字 abc"),
        "{}",
        err.message()
    );
}

#[test]
fn positions_that_differ_only_in_the_move_number_share_a_key() {
    for ply in ["", " 1", " 40", " 4294967295"] {
        assert_eq!(
            key(&format!("{BARE_BOARD} b -{ply}")),
            key(&format!("{BARE_BOARD} b - 1")),
            "{ply}"
        );
    }
}
