//! 棋譜（JKF）の、各形式の文字列への変換。oxshogi の出力と、このアプリが保存する表記の違いを隠蔽する。

use oxshogi::{
    export_csa, export_jkf, export_ki2, export_kif, import_jkf, CsaExportOptions, InvalidJkfError,
    Jkf, Ki2ExportOptions, KifExportOptions, Record,
};

use crate::kifu::format::KifuFormat;
use ::fs::error::{FsError, FsErrorCode};

/// 棋譜を変換できない理由。
#[derive(Debug, thiserror::Error)]
pub enum ConversionError {
    /// oxshogi が JKF を読み取れない。定義されていない手合割、駒がない升から移動する指し手などが該当する
    #[error("{0}")]
    Unreadable(#[from] InvalidJkfError),
    /// 正規化する JKF を、oxshogi が読み取れない
    #[error("normalize failed: {0}")]
    Unnormalizable(#[source] InvalidJkfError),
    /// `preset` が `OTHER` で、`data` がない
    #[error("initial: preset OTHER has no board")]
    NoBoard,
    /// JKF を JSON に変換できない
    #[error("{0}")]
    Json(#[from] serde_json::Error),
}

impl From<ConversionError> for FsError {
    fn from(error: ConversionError) -> Self {
        Self::new(FsErrorCode::KifuConversionFailed, error.to_string())
    }
}

/// `jkf` を `format` の形式の文字列に変換する。指し手がない棋譜も、開始局面を記載する。CSA の文字列は、本譜だけを含む。
///
/// `jkf` を正規化しない。JKF の形式の場合は、受け取った値をそのまま JSON に変換する。
/// 局面から計算する項目（`capture`、`same`、`relative` など）を設定する場合は、先に [`normalized`] を呼び出す。
///
/// # エラー
///
/// `jkf` を棋譜として読み取れない場合に返す。JKF の形式の場合は、読み取れるかどうかを検査しない。
pub fn to_text(jkf: &Jkf, format: KifuFormat) -> Result<String, ConversionError> {
    Ok(match format {
        KifuFormat::Kif => {
            in_saved_board_style(&export_kif(&record_of(jkf)?, &KifExportOptions::default()))
        }
        KifuFormat::Ki2 => {
            in_saved_board_style(&export_ki2(&record_of(jkf)?, &Ki2ExportOptions::default()))
        }
        KifuFormat::Csa => export_csa(
            &record_of(&with_one_line_comments(jkf))?,
            &CsaExportOptions::default(),
        ),
        KifuFormat::Jkf => serde_json::to_string_pretty(jkf)?,
    })
}

/// 手番、駒、取った駒、`same`、`relative`、消費時間の合計を、局面と指し手から計算し直した JKF を返す。
///
/// コメントの末尾の空白と改行は失われる。
///
/// # エラー
///
/// oxshogi が `jkf` を読み取れない場合に、[`ConversionError::Unnormalizable`] を返す。
pub fn normalized(jkf: &Jkf) -> Result<Jkf, ConversionError> {
    let record = import_jkf(jkf).map_err(ConversionError::Unnormalizable)?;
    Ok(export_jkf(&record))
}

fn record_of(jkf: &Jkf) -> Result<Record, ConversionError> {
    // oxshogi の `import_jkf` は、`preset` が `OTHER` で `data` がない場合に、駒が1つもない局面として読み取る。
    let has_no_board = jkf
        .initial
        .as_ref()
        .is_some_and(|initial| initial.preset == "OTHER" && initial.data.is_none());
    if has_no_board {
        return Err(ConversionError::NoBoard);
    }
    Ok(import_jkf(jkf)?)
}

const LINES_FROM_GOTE_HAND_TO_TURN: usize = 15;

const HAND_ORDER: &str = "飛角金銀桂香歩";

// oxshogi の `export_kif` と `export_ki2` は、局面図の前に `手合割：その他` の行を出力しない。
// 持ち駒を歩、香、桂、銀、金、角、飛の順に出力して、先手番の場合も `先手番` の行を出力する。
fn in_saved_board_style(text: &str) -> String {
    let lines: Vec<&str> = text.split('\n').collect();
    let board_at = lines
        .iter()
        .take_while(|line| !starts_moves(line))
        .position(|line| line.starts_with("後手の持駒："));
    let Some((header, from_board)) = board_at.map(|at| lines.split_at(at)) else {
        return text.to_owned();
    };
    let Some((board, moves)) = from_board.split_first_chunk::<LINES_FROM_GOTE_HAND_TO_TURN>()
    else {
        return text.to_owned();
    };

    let [gote_hand, squares @ .., sente_hand, turn] = board;
    let gote_hand = in_hand_order(gote_hand);
    let sente_hand = in_hand_order(sente_hand);
    let turn: &[&str] = if *turn == "先手番" { &[] } else { &[turn] };

    [
        header,
        &["手合割：その他", &gote_hand],
        squares,
        &[&sente_hand],
        turn,
        moves,
    ]
    .concat()
    .join("\n")
}

fn starts_moves(line: &str) -> bool {
    line.starts_with("手数----") || line.starts_with(['▲', '△'])
}

fn in_hand_order(line: &str) -> String {
    let Some((label, held)) = line.split_once('：').filter(|(_, held)| *held != "なし") else {
        return line.to_owned();
    };
    let mut pieces: Vec<&str> = held
        .split('\u{3000}')
        .filter(|piece| !piece.is_empty())
        .collect();
    pieces.sort_by_key(|piece| piece.chars().next().and_then(|kind| HAND_ORDER.find(kind)));
    let pieces: String = pieces
        .iter()
        .map(|piece| format!("{piece}\u{3000}"))
        .collect();
    format!("{label}：{pieces}")
}

// oxshogi の `export_csa` は、コメントを `\n` だけで行に分割して、空の行も `'*` として出力する。
fn with_one_line_comments(jkf: &Jkf) -> Jkf {
    let mut jkf = jkf.clone();
    for comments in jkf.moves.iter_mut().filter_map(|m| m.comments.as_mut()) {
        *comments = comments
            .iter()
            .flat_map(|comment| comment.split(['\n', '\r']))
            .filter(|line| !line.is_empty())
            .map(str::to_owned)
            .collect();
    }
    jkf
}

#[cfg(test)]
pub(super) mod reading {
    use super::*;
    use oxshogi::{import_csa, import_jkf_string, import_ki2, import_kif};

    pub fn read_back(text: &str, ext: &str) -> Result<Jkf, String> {
        match ext {
            "kif" => import_kif(text)
                .map(|read| read.record)
                .map_err(|e| e.to_string()),
            "ki2" => import_ki2(text)
                .map(|read| read.record)
                .map_err(|e| e.to_string()),
            "csa" => import_csa(text)
                .map(|read| read.record)
                .map_err(|e| e.to_string()),
            "jkf" => import_jkf_string(text).map_err(|e| e.to_string()),
            _ => panic!("棋譜の拡張子ではない: {ext}"),
        }
        .map(|record| export_jkf(&record))
    }
}

#[cfg(test)]
mod tests {
    use super::reading::read_back;
    use super::*;
    use oxshogi::{JkfColor as Color, JkfHeader, JkfInitial, JkfMoveWithForksAndInfo};
    use std::path::Path;
    use test_support::kifu::one_move_kif;

    fn format_of(ext: &str) -> KifuFormat {
        serde_json::from_value(ext.into()).expect("棋譜の形式の名前")
    }

    const GOTE_START_KIF: &str = "\
後手の持駒：なし
  ９ ８ ７ ６ ５ ４ ３ ２ １
+---------------------------+
| ・ ・ ・ ・ ・ ・ ・ ・v玉|一
| ・ ・ ・ ・ ・ ・ ・ ・ ・|二
| ・ ・ ・ ・v歩 ・ ・ ・ ・|三
| ・ ・ ・ ・ 歩 ・ ・ ・ ・|四
| ・ ・ ・ ・ ・ ・ ・ ・ ・|五
| ・ ・ ・ ・ ・ ・ ・ ・ ・|六
| ・ ・ ・ ・ ・ ・ ・ ・ ・|七
| ・ ・ ・ ・ ・ ・ ・ ・ ・|八
| 玉 ・ ・ ・ ・ ・ ・ ・ ・|九
+---------------------------+
先手の持駒：なし
後手番
手数----指手---------消費時間--
   1 ５四歩(53)   ( 0:01/00:00:01)
";

    fn initial_color(jkf: &Jkf) -> Option<Color> {
        jkf.initial.as_ref()?.data.as_ref().map(|d| d.color)
    }

    fn blank_with(initial: JkfInitial) -> Jkf {
        Jkf {
            header: JkfHeader::new(),
            initial: Some(initial),
            moves: vec![JkfMoveWithForksAndInfo::default()],
        }
    }

    #[test]
    fn a_named_handicap_is_written_and_reopened_by_its_name() {
        let handicaps = [
            ("3", "三枚落ち"),
            ("5", "五枚落ち"),
            ("5_L", "左五枚落ち"),
            ("7_L", "左七枚落ち"),
            ("7_R", "右七枚落ち"),
        ];
        for (preset, name) in handicaps {
            let jkf: Jkf = serde_json::from_value(serde_json::json!({
                "header": {}, "initial": { "preset": preset }, "moves": [{}]
            }))
            .expect("手合割の語だけの JKF");
            for ext in ["kif", "ki2", "jkf"] {
                let written = to_text(&jkf, format_of(ext)).expect("書ける");
                if ext == "jkf" {
                    let initial = &serde_json::from_str::<serde_json::Value>(&written)
                        .expect("JSON")["initial"];
                    assert_eq!(
                        initial,
                        &serde_json::json!({ "preset": preset }),
                        "{written}"
                    );
                } else {
                    assert!(
                        written
                            .lines()
                            .any(|line| line == format!("手合割：{name}")),
                        "{ext}\n{written}"
                    );
                    assert!(!written.contains("後手の持駒"), "{ext}\n{written}");
                }
                let reopened = read_back(&written, ext).expect("開き直せる");
                assert_eq!(
                    reopened
                        .initial
                        .as_ref()
                        .map(|initial| initial.preset.as_str()),
                    Some(preset),
                    "{ext}\n{written}"
                );
            }
        }
    }

    #[test]
    fn gote_start_is_written_once_and_survives_a_round_trip() {
        let source = read_back(GOTE_START_KIF, "kif").expect("後手番の KIF が読めること");
        assert_eq!(initial_color(&source), Some(Color::White));
        let moves = source.moves.len();

        for ext in ["kif", "ki2"] {
            let out = to_text(&normalized(&source).expect("正規化"), format_of(ext))
                .unwrap_or_else(|e| panic!("{ext} への変換: {e}"));

            assert_eq!(
                out.matches("後手番").count(),
                1,
                "{ext} の「後手番」が1行でない:\n{out}"
            );

            let back = read_back(&out, ext).unwrap_or_else(|e| panic!("{ext} の読み戻し: {e}"));
            assert_eq!(initial_color(&back), Some(Color::White), "{ext} の手番");
            assert_eq!(back.moves.len(), moves, "{ext} の指し手が落ちた");
        }
    }

    #[test]
    fn every_format_keeps_the_moves() {
        let source = read_back(&one_move_kif("平手"), "kif").expect("題材の KIF が読めること");

        for ext in ["kif", "ki2", "csa", "jkf"] {
            let written = to_text(&source, format_of(ext))
                .unwrap_or_else(|e| panic!("{ext} を書けない: {}", e));

            let back = read_back(&written, ext)
                .unwrap_or_else(|e| panic!("{ext} として読み戻せない: {e}\n{written}"));
            assert_eq!(back.moves.len(), source.moves.len(), "{ext} の指し手");
        }
    }

    #[test]
    fn no_format_exports_a_blank_record_as_nothing() {
        let blank = blank_with(JkfInitial {
            preset: "HIRATE".to_owned(),
            data: None,
        });

        for ext in ["kif", "ki2", "csa", "jkf"] {
            let text = to_text(&blank, format_of(ext))
                .unwrap_or_else(|e| panic!("{ext} を書けない: {}", e));
            assert!(!text.is_empty(), "{ext} が空になっている");
        }

        let ki2 = to_text(&blank, format_of("ki2")).expect("書けること");
        assert!(
            ki2.contains("手合割"),
            "KI2 が開始局面を名乗っていない: {ki2:?}"
        );
    }

    #[test]
    fn a_composed_position_survives_every_format() {
        use oxshogi::{
            JkfBoard, JkfColor as Color, JkfHand as Hand, JkfInitialData, JkfKind as Kind,
            JkfSquare as Piece,
        };

        let at = |color: Color, kind: Kind| Piece {
            color: Some(color),
            kind: Some(kind),
        };
        let mut board = vec![vec![Piece::default(); 9]; 9];
        board[4][0] = at(Color::White, Kind::Ou);
        board[4][2] = at(Color::Black, Kind::Ki);
        board[4][8] = at(Color::Black, Kind::Ou);

        let composed = JkfInitialData {
            color: Color::White,
            board: JkfBoard::Squares(board),
            hands: [
                Hand {
                    ki: Some(1),
                    ..Hand::default()
                },
                Hand::default(),
            ],
        };

        let source = blank_with(JkfInitial {
            preset: "OTHER".to_owned(),
            data: Some(composed.clone()),
        });

        for ext in ["kif", "ki2", "csa", "jkf"] {
            let written = to_text(&source, format_of(ext))
                .unwrap_or_else(|e| panic!("{ext} を書けない: {}", e));

            let back = read_back(&written, ext)
                .unwrap_or_else(|e| panic!("{ext} として読み戻せない: {e}\n{written}"));

            let data = back
                .initial
                .as_ref()
                .unwrap_or_else(|| panic!("{ext} が開始局面を落とした:\n{written}"))
                .data
                .as_ref()
                .unwrap_or_else(|| panic!("{ext} が盤面を落とした:\n{written}"));

            let held = |hands: &[Hand; 2]| -> Vec<i64> {
                hands
                    .iter()
                    .flat_map(|hand| {
                        let hand = serde_json::to_value(hand).expect("持ち駒を JSON にできる");
                        ["FU", "KY", "KE", "GI", "KI", "KA", "HI"]
                            .map(|kind| hand[kind].as_i64().unwrap_or(0))
                    })
                    .collect()
            };
            assert_eq!(data.board, composed.board, "{ext} の盤:\n{written}");
            assert_eq!(
                held(&data.hands),
                held(&composed.hands),
                "{ext} の持ち駒:\n{written}"
            );
            assert_eq!(data.color, composed.color, "{ext} の手番:\n{written}");
        }
    }

    #[test]
    fn what_could_not_be_written_is_named_in_the_message() {
        let mut jkf = read_back(&one_move_kif("平手"), "kif").expect("題材の KIF が読めること");
        jkf.moves[1]
            .recorded_move
            .as_mut()
            .expect("指し手が無い")
            .from = Some(oxshogi::JkfPlaceFormat { x: 5, y: 5 });

        let err = FsError::from(to_text(&jkf, format_of("kif")).expect_err("読めない手を書いた"));
        assert!(
            matches!(err.code, FsErrorCode::KifuConversionFailed),
            "{:?}",
            err.code
        );
        let unnormalizable = normalized(&jkf).expect_err("読めない手を正規化した");
        assert!(
            unnormalizable.to_string().starts_with("normalize failed: "),
            "{unnormalizable}"
        );
        assert!(
            err.message.contains("invalid move"),
            "oxshogi の名指しが消えている: {}",
            err.message
        );
    }

    #[test]
    fn an_other_preset_without_a_board_is_not_written() {
        let jkf = blank_with(JkfInitial {
            preset: "OTHER".to_owned(),
            data: None,
        });

        for ext in ["kif", "ki2", "csa"] {
            let err =
                FsError::from(to_text(&jkf, format_of(ext)).expect_err("盤の無い OTHER を書いた"));
            assert!(
                matches!(err.code, FsErrorCode::KifuConversionFailed),
                "{ext}: {:?}",
                err.code
            );
        }
    }

    #[test]
    fn new_kifu_fixture_matches_what_create_writes() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/new_kifu_files.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let cases = fixture["cases"].as_array().expect("cases が配列でない");
        assert!(!cases.is_empty(), "cases が空");

        for case in cases {
            let label = case["label"].as_str().expect("label が無い");
            let jkf: Jkf = serde_json::from_value(case["jkf"].clone()).expect("jkf が読めない");
            let files = case["files"].as_object().expect("files が無い");
            assert_eq!(files.len(), 3, "{label}: kif・ki2・csa の3つを並べる");

            for (ext, expected) in files {
                let content = normalized(&jkf)
                    .and_then(|jkf| to_text(&jkf, format_of(ext)))
                    .unwrap_or_else(|e| panic!("{label} の {ext} を書き出せない: {e:?}"));

                let mut actual: Vec<&str> = content.lines().collect();
                let mut expected: Vec<&str> = expected
                    .as_array()
                    .expect("files の値が配列でない")
                    .iter()
                    .map(|line| line.as_str().expect("行が文字列でない"))
                    .collect();
                actual.sort_unstable();
                expected.sort_unstable();
                assert_eq!(
                    actual, expected,
                    "{label} の {ext}: 新規作成の本文が fixture と違う。fixture の files を作り直し、\
                     `npm run test` で newKifuFixture.check.test.ts が通る（作った棋譜を画面が開ける）ことを確かめる"
                );
            }

            let content = normalized(&jkf)
                .and_then(|jkf| to_text(&jkf, KifuFormat::Jkf))
                .unwrap_or_else(|e| panic!("{label} の jkf を書き出せない: {e:?}"));
            let written: serde_json::Value =
                serde_json::from_str(&content).expect("書いた jkf が JSON でない");
            assert_eq!(
                written["moves"][0]["comments"], case["jkf"]["moves"][0]["comments"],
                "{label} の jkf: 開始局面のコメントが fixture と違う"
            );
        }
    }

    fn assert_csa_matches_round_trip_fixture(name: &str, ts_test: &str) {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name);
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let jkf: Jkf = serde_json::from_value(fixture["jkf"].clone()).expect("jkf が読めない");
        let expected: Vec<&str> = fixture["csa"]
            .as_array()
            .expect("csa が配列でない")
            .iter()
            .map(|line| line.as_str().expect("行が文字列でない"))
            .collect();

        let content = to_text(&jkf, format_of("csa")).expect("CSA を書けない");

        assert_eq!(
            content.lines().collect::<Vec<_>>(),
            expected,
            "画面の JKF から書いた CSA が {name} と違う。fixture の csa を作り直したら、\
             `npm run test` で {ts_test} が通る（画面が同じ JKF に読み戻す）ことを確認する"
        );
    }

    #[test]
    fn csa_for_viewer_matches_the_shared_round_trip() {
        assert_csa_matches_round_trip_fixture(
            "csa_comment_round_trip.json",
            "csaCommentRoundTrip.check.test.ts",
        );
    }

    #[test]
    fn kifu_tags_match_the_shared_round_trip() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/kifu_tags_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let jkf: Jkf = serde_json::from_value(fixture["jkf"].clone()).expect("jkf が読めない");
        let files = fixture["files"].as_object().expect("files が無い");
        assert_eq!(files.len(), 2, "kif・ki2 の2つを並べる");

        for (ext, expected) in files {
            let content = to_text(&jkf, format_of(ext))
                .unwrap_or_else(|e| panic!("{ext} を書き出せない: {e:?}"));
            let mut actual: Vec<&str> = content.lines().collect();
            let mut expected: Vec<&str> = expected
                .as_array()
                .expect("files の値が配列でない")
                .iter()
                .map(|line| line.as_str().expect("行が文字列でない"))
                .collect();
            actual.sort_unstable();
            expected.sort_unstable();
            assert_eq!(
                actual, expected,
                "{ext}: タグを持つ棋譜の本文が fixture と違う。fixture の files を作り直したら、\
                 `npm run test` で kifuTagsRoundTrip.check.test.ts が通る（画面が同じタグに読み戻す）ことを確認する"
            );
        }

        let content = to_text(&jkf, format_of("jkf")).expect("jkf を書き出せない");
        let written: serde_json::Value =
            serde_json::from_str(&content).expect("書いた jkf が JSON でない");
        assert_eq!(written["header"]["tags"], fixture["jkf"]["header"]["tags"]);
    }

    #[test]
    fn csa_header_matches_the_shared_round_trip() {
        assert_csa_matches_round_trip_fixture(
            "csa_header_round_trip.json",
            "csaHeaderRoundTrip.check.test.ts",
        );
    }

    #[test]
    fn a_comment_that_looks_like_a_board_is_left_alone() {
        let jkf: Jkf = serde_json::from_value(serde_json::json!({
            "header": {},
            "moves": [{ "comments": [format!("後手の持駒：歩　飛　{}", "\n盤".repeat(20))] }],
        }))
        .expect("コメントだけの JKF");
        for ext in ["kif", "ki2"] {
            let written = to_text(&jkf, format_of(ext)).expect("書けること");
            assert!(!written.contains("手合割：その他"), "{ext}\n{written}");
            assert!(written.contains("後手の持駒：歩　飛"), "{ext}\n{written}");
        }
    }

    #[test]
    fn a_header_that_looks_like_a_move_ends_the_search_for_the_board() {
        let source = read_back(GOTE_START_KIF, "kif").expect("題材の KIF が読めること");
        for name in ["▲先手", "△後手", "手数----"] {
            let mut jkf = source.clone();
            jkf.header.insert(name.to_owned(), "甲".to_owned());
            for ext in ["kif", "ki2"] {
                let written = to_text(&jkf, format_of(ext)).expect("書けること");
                assert!(written.contains(name), "{ext}\n{written}");
                assert!(!written.contains("手合割：その他"), "{ext}\n{written}");
            }
        }
    }

    #[test]
    fn a_board_is_written_in_the_saved_style() {
        let line_after = |text: &str, head: &str| -> Vec<String> {
            text.lines()
                .skip_while(|line| !line.starts_with(head))
                .take(2)
                .map(str::to_owned)
                .collect()
        };
        for (turn, last) in [(0, "手数----指手---------消費時間--"), (1, "後手番")] {
            let mut board = vec![vec![serde_json::json!({}); 9]; 9];
            board[4][0] = serde_json::json!({ "color": 1, "kind": "OU" });
            let jkf: Jkf = serde_json::from_value(serde_json::json!({
                "header": { "先手": "甲" },
                "initial": { "preset": "OTHER", "data": {
                    "color": turn,
                    "board": board,
                    "hands": [{ "FU": 2, "KY": 0, "KE": 0, "GI": 0, "KI": 1, "KA": 0, "HI": 1 }, {}],
                } },
                "moves": [{}],
            }))
            .expect("局面だけの JKF");

            let kif = to_text(&jkf, KifuFormat::Kif).expect("書けること");

            assert_eq!(
                line_after(&kif, "手合割"),
                ["手合割：その他", "後手の持駒：なし"],
                "{kif}"
            );
            assert_eq!(
                line_after(&kif, "先手の持駒"),
                ["先手の持駒：飛\u{3000}金\u{3000}歩二\u{3000}", last],
                "{kif}"
            );
        }
    }
}
