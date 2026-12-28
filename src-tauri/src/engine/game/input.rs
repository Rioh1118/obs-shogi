//! 対局の設定と指し手の形式の検査。USI の行に含められる形式と上限を隠蔽する。将棋のルールは検査しない。

use crate::engine::logging::shown;
use crate::engine::protocol::contains_usi_breaking_char;
use crate::engine::setup::MAX_WIRE_FIELD;
use crate::engine::start_input::{validate_input, StartInput};

use super::types::*;

/// 1局の指し手の数の上限。棋譜の開始局面からの指し手を数える
pub(super) const MAX_PLIES: usize = 2000;

/// 対局の設定が、エンジンを起動する前に確認できる条件を満たすことを検査する。評価関数と定跡のファイルの有無と、
/// 指し手が合法手であるかどうかは検査しない。
pub(super) fn validate_settings(settings: &GameSettings) -> Result<(), String> {
    settings
        .black_time
        .validate()
        .map_err(|e| format!("black: {e}"))?;
    settings
        .white_time
        .validate()
        .map_err(|e| format!("white: {e}"))?;

    let uses_byoyomi = settings.black_time.byoyomi_ms > 0 || settings.white_time.byoyomi_ms > 0;
    let uses_increment =
        settings.black_time.increment_ms > 0 || settings.white_time.increment_ms > 0;
    if uses_byoyomi && uses_increment {
        return Err("byoyomi and increment cannot be mixed between the two sides".to_string());
    }

    if contains_usi_breaking_char(&settings.start_sfen) {
        return Err("start_sfen contains a forbidden control character".to_string());
    }
    if settings.start_sfen.len() > MAX_WIRE_FIELD {
        return Err(format!(
            "start_sfen is {} bytes; the limit is {MAX_WIRE_FIELD}",
            settings.start_sfen.len()
        ));
    }
    for side in SIDES {
        let name = settings.spec(side).name();
        if name.len() > MAX_NAME_BYTES {
            return Err(format!(
                "{side:?} name is {} bytes ({} chars); the limit is {MAX_NAME_BYTES} bytes",
                name.len(),
                name.chars().count()
            ));
        }

        let PlayerSpec::Engine {
            options,
            eval_path,
            book,
            ..
        } = settings.spec(side)
        else {
            continue;
        };
        validate_input(&StartInput {
            values: options.clone(),
            eval_path: eval_path.clone(),
            book: book.clone(),
        })
        .map_err(|e| format!("{side:?}: {e}"))?;
    }
    validate_start_sfen(&settings.start_sfen)?;
    if settings.initial_moves.len() >= MAX_PLIES {
        return Err(format!(
            "initial_moves has {} moves; the limit is {} (one move must be playable)",
            settings.initial_moves.len(),
            MAX_PLIES - 1
        ));
    }
    for mv in &settings.initial_moves {
        validate_usi_move(mv)?;
    }
    Ok(())
}

fn validate_start_sfen(sfen: &str) -> Result<(), String> {
    let fields: Vec<&str> = sfen.split_whitespace().collect();

    if fields.first() == Some(&"startpos") {
        return Err("start_sfen must be a full SFEN, not \"startpos\"".to_string());
    }
    if fields.len() != 4 {
        return Err(format!(
            "start_sfen must have 4 fields (board, side, hands, ply), got {}",
            fields.len()
        ));
    }
    if fields[0].split('/').count() != 9 {
        return Err("start_sfen board must have 9 ranks separated by '/'".to_string());
    }
    if Side::from_sfen_token(fields[1]).is_none() {
        return Err("start_sfen must have \"b\" or \"w\" as its second field".to_string());
    }
    if fields[3].parse::<u32>().is_err() {
        return Err("start_sfen ply must be a number".to_string());
    }
    Ok(())
}

/// 棋譜の開始局面から `played` 手を指した後の手番を返す。`settings` は `validate_settings` で検査済みとする。
pub(super) fn derive_side_after(settings: &GameSettings, played: usize) -> Side {
    let root = settings
        .start_sfen
        .split_whitespace()
        .nth(1)
        .and_then(Side::from_sfen_token)
        .unwrap_or(Side::Black);

    if played.is_multiple_of(2) {
        root
    } else {
        root.opponent()
    }
}

/// `position sfen` の後に送る文字列を返す。
pub(super) fn position_argument(start_sfen: &str, moves: &[String]) -> String {
    if moves.is_empty() {
        start_sfen.to_string()
    } else {
        format!("{start_sfen} moves {}", moves.join(" "))
    }
}

/// 指し手の長さと文字を検査する。合法手であるかどうかは検査しない。エラーの説明は、長さが制限済みで、制御文字を
/// 含まない。
pub(super) fn validate_usi_move(usi_move: &str) -> Result<(), String> {
    if usi_move.is_empty() {
        return Err("move is empty".to_string());
    }
    if usi_move.len() > MAX_USI_MOVE_BYTES {
        return Err(format!(
            "move is too long: {} bytes; the limit is {MAX_USI_MOVE_BYTES}",
            usi_move.len()
        ));
    }
    if !usi_move.is_ascii()
        || usi_move
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(format!(
            "move has an unusable shape: {}",
            shown(usi_move, MAX_USI_MOVE_BYTES)
        ));
    }
    Ok(())
}

const MAX_USI_MOVE_BYTES: usize = 8;

pub(crate) const MAX_NAME_BYTES: usize = 128;

#[cfg(test)]
mod tests {
    use super::super::fixtures::{minutes, two_humans, HIRATE};
    use super::*;
    use crate::engine::setup::MAX_SENT_OPTIONS;
    use crate::engine::types::BookChoice;

    #[test]
    fn every_way_to_stretch_the_wire_is_checked_at_the_door() {
        validate_settings(&two_humans(vec![])).expect("平手を断っている");

        let engine = |options: Vec<SetOptionValue>| PlayerSpec::Engine {
            name: "エンジン".to_string(),
            engine_path: "/path".to_string(),
            work_dir: None,
            options,
            ponder: false,
            eval_path: None,
            book: None,
        };
        let option = |value: String| SetOptionValue {
            name: "EvalDir".to_string(),
            value,
        };

        let mut settings = two_humans(vec![]);
        settings.black = engine(vec![option("/very/long/path/to/eval".to_string()); 32]);
        validate_settings(&settings).expect("32件の option を断っている");

        let mut settings = two_humans(vec![]);
        settings.start_sfen = format!(
            "{}{} b - 1",
            HIRATE.split(' ').next().expect("盤面欄がある"),
            "1".repeat(MAX_WIRE_FIELD)
        );
        let error = validate_settings(&settings).expect_err("長すぎる SFEN を通している");
        assert!(error.contains("bytes"), "断る理由が変わっている: {error}");

        let mut settings = two_humans(vec![]);
        settings.black = engine(vec![option("x".to_string()); MAX_SENT_OPTIONS + 1]);
        validate_settings(&settings).expect_err("多すぎる option を通している");

        let mut settings = two_humans(vec![]);
        settings.black = engine(vec![option("x".repeat(MAX_WIRE_FIELD + 1))]);
        validate_settings(&settings).expect_err("長すぎる option の値を通している");

        let mut settings = two_humans(vec![]);
        settings.black = engine(vec![option("/eval\ninjected".to_string())]);
        let error =
            validate_settings(&settings).expect_err("改行を含む option の値を入口で通している");
        assert!(
            error.contains("control character"),
            "断る理由が変わっている: {error}"
        );

        let with_paths = |eval_path: Option<String>, book: Option<BookChoice>| PlayerSpec::Engine {
            name: "エンジン".to_string(),
            engine_path: "/path".to_string(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path,
            book,
        };
        let mut settings = two_humans(vec![]);
        settings.black = with_paths(Some("/eval\ninjected".to_string()), None);
        validate_settings(&settings).expect_err("改行を含む評価関数のパスを入口で通している");

        let mut settings = two_humans(vec![]);
        settings.black = with_paths(
            None,
            Some(BookChoice {
                path: "x".repeat(MAX_WIRE_FIELD + 1),
                use_in_analysis: true,
            }),
        );
        validate_settings(&settings).expect_err("長すぎる定跡のパスを入口で通している");
    }

    #[test]
    fn a_name_that_only_goes_back_to_the_app_is_checked_too() {
        for name in [
            "YaneuraOu NNUE 7.0.0 64ZEN2",
            "Kristallweizen-Kai-Ultimate-2021 (YaneuraOu NNUE 6.00 64AVX2)",
            "先手（わたし）",
            "第4期叡王戦本戦 佐々木大地七段",
            "水匠5改（やねうら王 7.6.1）",
        ] {
            let mut settings = two_humans(vec![]);
            settings.black = PlayerSpec::Human {
                name: name.to_string(),
            };
            validate_settings(&settings).unwrap_or_else(|e| panic!("{name} を断っている: {e}"));
        }

        let mut settings = two_humans(vec![]);
        settings.black = PlayerSpec::Human {
            name: "x".repeat(MAX_NAME_BYTES + 1),
        };
        let error = validate_settings(&settings).expect_err("長すぎる表示名を通している");
        assert!(error.contains("bytes"), "断る理由が変わっている: {error}");
    }

    #[test]
    fn settings_accept_every_pair_of_time_limits_we_want_to_support() {
        let allowed: [(&str, TimeLimit, TimeLimit); 5] = [
            ("先後とも切れ負け", minutes(10), minutes(10)),
            ("先後で持ち時間が違う（ハンデ）", minutes(10), minutes(5)),
            (
                "先後とも秒読み。長さは違う",
                TimeLimit {
                    main_ms: 0,
                    byoyomi_ms: 60_000,
                    increment_ms: 0,
                },
                TimeLimit {
                    main_ms: 0,
                    byoyomi_ms: 30_000,
                    increment_ms: 0,
                },
            ),
            (
                "先後ともフィッシャー。加算が違う",
                TimeLimit {
                    main_ms: 300_000,
                    byoyomi_ms: 0,
                    increment_ms: 10_000,
                },
                TimeLimit {
                    main_ms: 300_000,
                    byoyomi_ms: 0,
                    increment_ms: 5_000,
                },
            ),
            (
                "片側だけ秒読み付き（もう片方は秒読み0）",
                TimeLimit {
                    main_ms: 600_000,
                    byoyomi_ms: 30_000,
                    increment_ms: 0,
                },
                minutes(10),
            ),
        ];

        for (label, black, white) in allowed {
            let mut settings = two_humans(vec![]);
            settings.black_time = black;
            settings.white_time = white;
            assert!(
                validate_settings(&settings).is_ok(),
                "{label} が弾かれた: {:?}",
                validate_settings(&settings)
            );
        }
    }

    #[test]
    fn settings_reject_mixing_byoyomi_and_increment_across_the_two_sides() {
        let mut settings = two_humans(vec![]);
        settings.black_time = TimeLimit {
            main_ms: 0,
            byoyomi_ms: 30_000,
            increment_ms: 0,
        };
        settings.white_time = TimeLimit {
            main_ms: 300_000,
            byoyomi_ms: 0,
            increment_ms: 5_000,
        };
        assert!(settings.black_time.validate().is_ok());
        assert!(settings.white_time.validate().is_ok());
        assert!(validate_settings(&settings).is_err());
    }

    #[test]
    fn settings_reject_startpos_because_position_sfen_is_prepended() {
        let mut settings = two_humans(vec![]);
        settings.start_sfen = "startpos".to_string();
        assert!(validate_settings(&settings).is_err());
    }

    #[test]
    fn settings_reject_an_sfen_without_a_side_field() {
        let mut settings = two_humans(vec![]);
        settings.start_sfen =
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL".to_string();
        assert!(validate_settings(&settings).is_err());
    }

    #[test]
    fn start_sfen_is_checked_as_a_wire_format() {
        for ok in [
            HIRATE,
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 42",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b P2p 7",
        ] {
            assert!(validate_start_sfen(ok).is_ok(), "通らない: {ok}");
        }

        for (ng, why) in [
            ("startpos", "`position sfen startpos` という壊れた行になる"),
            (
                "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -",
                "手数が無い（3フィールド）",
            ),
            (
                "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1 extra",
                "余分なフィールド",
            ),
            (
                "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1 b - 1",
                "段が8つしかない",
            ),
            (
                "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL x - 1",
                "手番が `b` でも `w` でもない",
            ),
            (
                "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - one",
                "手数が数でない",
            ),
        ] {
            assert!(
                validate_start_sfen(ng).is_err(),
                "弾けていない（{why}）: {ng}"
            );
        }
    }

    #[test]
    fn position_is_built_as_sfen_plus_moves() {
        assert_eq!(position_argument(HIRATE, &[]), HIRATE);
        assert_eq!(
            position_argument(HIRATE, &["7g7f".to_string(), "3c3d".to_string()]),
            format!("{HIRATE} moves 7g7f 3c3d")
        );
    }

    #[test]
    fn move_shape_is_checked_but_legality_is_not() {
        for mv in ["7g7f", "8h2b+", "P*5e", "5a5b"] {
            assert!(validate_usi_move(mv).is_ok(), "{mv} が弾かれた");
        }
        assert!(validate_usi_move("1a1a").is_ok());

        assert!(validate_usi_move("").is_err());
        assert!(validate_usi_move("7g 7f").is_err());
        assert!(validate_usi_move("7g7f\nquit").is_err());
        assert!(validate_usi_move("７六歩").is_err());
        assert!(validate_usi_move("aaaaaaaaa").is_err());
    }

    #[test]
    fn a_refusal_never_carries_the_raw_move() {
        let long = "x".repeat(300_000);
        let error = validate_usi_move(&long).expect_err("長すぎる手を通している");
        assert!(
            error.len() < 100,
            "断り文句が渡された値の長さに引きずられている: {} バイト",
            error.len()
        );

        assert!(
            error.contains("300000"),
            "実際の長さを報告していない: {error}"
        );

        let sneaky = validate_usi_move("7g\nERROR").expect_err("改行を含む手を通している");
        assert!(
            !sneaky.contains('\n'),
            "改行をそのまま断り文句に載せている: {sneaky:?}"
        );
    }

    #[test]
    fn control_characters_are_rejected_across_the_whole_range() {
        for code in 0x00u8..=0x1F {
            let mv = format!("7g7{}", code as char);
            assert!(
                validate_usi_move(&mv).is_err(),
                "制御文字 {code:#04x} が通った"
            );
        }
    }
}
