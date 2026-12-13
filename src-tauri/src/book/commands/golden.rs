//! 定跡を開いて引いて辿った結果を、**読み手を替えても残る入口**から固定する。
//!
//! 読み手・鍵・辿り方のテストは、それぞれのモジュールの中で内部の関数を直接呼ぶので、
//! 読み手を差し替えると一緒に消える。ここは `open_book_inner`・`lookup_inner`・
//! `walk_inner` だけを通し、結果をフロントへ出る JSON の形で比べる。差し替えの前後で
//! 同じテストが緑なら「同じ局面に同じ候補手が出る」と言える。
//!
//! `.ybb` の題材は、このリポジトリの局面の詰め方を使わずに組む。
//! 局面の 32 バイトは配布物の索引から引き当てた値で、読み手を替えても正しさが変わらない。

use super::{lookup_inner, open_book_inner, walk_inner};
use crate::book::error::BookError;
use crate::book::session::BookState;
use crate::book::types::{BookInfo, LookupBookMovesInput, OpenBookInput, WalkBookLinesInput};
use serde_json::{json, Value};
use std::path::Path;

const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const AFTER_7G7F: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
const AFTER_3C3D: &str = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3";
/// 7g7f 3c3d 8h2b+ の後。盤に成った角と、先手の持駒の角
const EXCHANGED: &str = "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 4";
/// 先後とも複数種の持駒を持つ局面
const BOTH_HANDS: &str =
    "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b RG2Pb2gs2p 1";
/// `BOTH_HANDS` の持駒を別の順で書いたもの。引く側で並びを揃えていなければ外れる
const BOTH_HANDS_REORDERED: &str =
    "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b 2PGR2p2gsb 7";
const NOT_IN_BOOK: &str = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

/// 題材を書いて開き、`BookInfo` を JSON にして返す。`path` は一時ディレクトリなので外す
fn open(state: &BookState, dir: &Path, name: &str, bytes: &[u8]) -> (BookInfo, Value) {
    let path = dir.join(name);
    std::fs::write(&path, bytes).expect("題材を書けない");
    let info = tauri::async_runtime::block_on(open_book_inner(
        state,
        OpenBookInput {
            path: path.to_string_lossy().into_owned(),
        },
    ))
    .expect("開けるはず");

    let mut value = serde_json::to_value(&info).expect("JSON にできる");
    value.as_object_mut().expect("欄の並び").remove("path");
    value.as_object_mut().expect("欄の並び").remove("handle");
    (info, value)
}

fn lookup(state: &BookState, info: &BookInfo, sfen: &str) -> Value {
    let moves = tauri::async_runtime::block_on(lookup_inner(
        state,
        LookupBookMovesInput {
            handle: info.handle,
            sfen: sfen.to_string(),
        },
    ));
    to_json(moves)
}

fn walk(state: &BookState, info: &BookInfo, sfen: &str, moves: &[&str]) -> Value {
    let lines = tauri::async_runtime::block_on(walk_inner(
        state,
        WalkBookLinesInput {
            position: LookupBookMovesInput {
                handle: info.handle,
                sfen: sfen.to_string(),
            },
            moves: moves.iter().map(ToString::to_string).collect(),
        },
    ));
    to_json(lines)
}

fn to_json<T: serde::Serialize>(result: Result<T, BookError>) -> Value {
    serde_json::to_value(result.expect("引けるはず")).expect("JSON にできる")
}

/// やねうら王テキスト定跡。手数 0 の局面、欄の欠けた行、読めない欄を含む
fn db_book() -> String {
    format!(
        "#YANEURAOU-DB2016 1.00\n\
         sfen {HIRATE}\n\
         7g7f 3c3d 50 32 1000\n\
         2g2f none 40 30 500\n\
         sfen {AFTER_7G7F}\n\
         3c3d none 40 32 1\n\
         sfen {AFTER_3C3D}\n\
         8h2b+ none 60 32 1\n\
         sfen {EXCHANGED}\n\
         8c8d none 30 32 1\n\
         sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 0\n\
         8c8d\n\
         sfen {BOTH_HANDS}\n\
         R*5e none xx 10 2\n"
    )
}

#[test]
fn a_db_book_answers_the_same_through_the_entry() {
    let dir = test_support::dir::temp_dir("book-golden-db");
    let state = BookState::new();
    let (info, info_json) = open(&state, &dir, "golden.db", db_book().as_bytes());

    assert_eq!(
        info_json,
        json!({ "format": "yaneuraouDb", "positionCount": 6, "droppedFields": 1 })
    );

    let hirate = json!([
        { "usiMove": "7g7f", "ponder": "3c3d", "value": 50, "depth": 32, "count": 1000 },
        { "usiMove": "2g2f", "ponder": null, "value": 40, "depth": 30, "count": 500 },
    ]);
    // 書き方の揺れ（`startpos`・前置き・手数）は同じ局面として引く
    assert_eq!(lookup(&state, &info, "startpos"), hirate);
    assert_eq!(
        lookup(
            &state,
            &info,
            &format!("position sfen {}", HIRATE.replace(" 1", " 99"))
        ),
        hirate
    );
    // 定跡の側の手数が 0 でも、手数を見ずに引く
    assert_eq!(
        lookup(
            &state,
            &info,
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 5"
        ),
        json!([{ "usiMove": "8c8d", "ponder": null, "value": null, "depth": null, "count": null }])
    );
    // 持駒の並びが違っても同じ局面。読めない評価値は `null` で、数は `droppedFields` に出る
    assert_eq!(
        lookup(&state, &info, BOTH_HANDS_REORDERED),
        json!([{ "usiMove": "R*5e", "ponder": null, "value": null, "depth": 10, "count": 2 }])
    );
    assert_eq!(lookup(&state, &info, NOT_IN_BOOK), json!([]));

    assert_eq!(
        walk(&state, &info, HIRATE, &["7g7f", "2g2f", "9g9f", "5e5d"]),
        json!([
            { "usiMove": "7g7f", "plies": 4, "stopped": "outOfBook" },
            { "usiMove": "2g2f", "plies": 2, "stopped": "outOfBook" },
            { "usiMove": "9g9f", "plies": 1, "stopped": "outOfBook" },
            { "usiMove": "5e5d", "plies": 0, "stopped": "brokenMove" },
        ])
    );

    drop(state.close(info.handle).expect("閉じられるはず"));
    let _ = std::fs::remove_dir_all(&dir);
}

/// 先手の5七に歩があり、持駒にも歩がある。5五に歩を打つと二歩
const NIFU: &str = "4k4/9/9/9/9/9/4P4/9/4K4 b P 1";
const AFTER_NIFU: &str = "4k4/9/9/9/4P4/9/4P4/9/4K4 w - 2";
/// 先手の玉に5八の飛車が王手をかけている。1七の歩を突くと王手が残る
const IN_CHECK: &str = "4k4/9/9/9/9/9/8P/4r4/4K4 b - 1";
const AFTER_LEAVING_CHECK: &str = "4k4/9/9/9/9/8P/9/4r4/4K4 w - 2";

/// 反則の手（二歩、王手が残る手）と、余分な字の付いた手を含む定跡
fn illegal_db_book() -> String {
    format!(
        "#YANEURAOU-DB2016 1.00\n\
         sfen {HIRATE}\n\
         7g7fxyz none 0 1 1\n\
         sfen {NIFU}\n\
         P*5e none 0 1 1\n\
         sfen {AFTER_NIFU}\n\
         5a4a none 0 1 1\n\
         sfen {IN_CHECK}\n\
         1g1f none 0 1 1\n\
         sfen {AFTER_LEAVING_CHECK}\n\
         5a4a none 0 1 1\n"
    )
}

/// 定跡の中の反則の手で、辿るのをやめる。余分な字の付いた手は辿る。
///
/// 局面の規則を見て辿る（`docs/MIGRATION.md` の「受け入れる違いの一覧」の B2）。二歩と王手の残る手は
/// 0 手の壊れた行になり、`7g7fxyz` は `7g7f` として指して進む
#[test]
fn a_db_book_with_illegal_moves_stops_at_the_illegal_move() {
    let dir = test_support::dir::temp_dir("book-golden-illegal");
    let state = BookState::new();
    let (info, info_json) = open(&state, &dir, "illegal.db", illegal_db_book().as_bytes());

    assert_eq!(
        info_json,
        json!({ "format": "yaneuraouDb", "positionCount": 5, "droppedFields": 0 })
    );
    assert_eq!(
        lookup(&state, &info, HIRATE),
        json!([{ "usiMove": "7g7fxyz", "ponder": null, "value": 0, "depth": 1, "count": 1 }])
    );
    assert_eq!(
        lookup(&state, &info, NIFU),
        json!([{ "usiMove": "P*5e", "ponder": null, "value": 0, "depth": 1, "count": 1 }])
    );

    assert_eq!(
        walk(&state, &info, NIFU, &["P*5e"]),
        json!([{ "usiMove": "P*5e", "plies": 0, "stopped": "brokenMove" }])
    );
    assert_eq!(
        walk(&state, &info, IN_CHECK, &["1g1f"]),
        json!([{ "usiMove": "1g1f", "plies": 0, "stopped": "brokenMove" }])
    );
    // 7g7f として指せる。指した先はこの定跡に無いので 1 手で切れる
    assert_eq!(
        walk(&state, &info, HIRATE, &["7g7fxyz"]),
        json!([{ "usiMove": "7g7fxyz", "plies": 1, "stopped": "outOfBook" }])
    );

    drop(state.close(info.handle).expect("閉じられるはず"));
    let _ = std::fs::remove_dir_all(&dir);
}

/// `.ybb` の詰めた局面。配布物の `.ybb`（1.5 GB）の索引から引き当てた 32 バイト
/// （2026-11-21）
const HIRATE_PACKED: &str = "58a451220ceb67227e9653221caf447824c22b119e53221ceb6f223e9651220c";
const EXCHANGED_PACKED: &str = "59a451220ceb57227e9693241caf447824c22b119e53121ceb6f222ca344181e";
const BOTH_HANDS_PACKED: &str = "7c9b91140cab1458bc02e03802672200c09ae2fb07525846523000e743ce7b9f";

/// やねうら王の `Move16`。行き先 7 ビット、元 7 ビット（打つ手は駒の番号）、打つ、成る。
/// 升の番号は 1一 が 0、7六 が 59（筋が1つ進むごとに 9 増える）
const M_7G7F: u16 = 59 | (60 << 7);
const M_2G2F: u16 = 14 | (15 << 7);
const M_8C8D: u16 = 66 | (65 << 7);
const M_DROP_R_5E: u16 = 40 | (6 << 7) | (1 << 14);

fn bytes_of_hex(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("16進"))
        .collect()
}

/// 1局面の指し手。`Move16`、評価値、深さ
type Moves = &'static [(u16, i16, u16)];

/// 指し手に深さが付く `.ybb`。索引は詰めた局面の昇順（上の3つは既にその順）
fn ybb_book() -> Vec<u8> {
    let entries: [(&str, Moves); 3] = [
        (HIRATE_PACKED, &[(M_7G7F, 53, 40), (M_2G2F, 31, 38)]),
        (EXCHANGED_PACKED, &[(M_8C8D, -20, 12)]),
        (BOTH_HANDS_PACKED, &[(M_DROP_R_5E, 15, 20)]),
    ];
    let mut out = b"YANE-BINBOOK-V1\0".to_vec();
    out.extend_from_slice(&(entries.len() as u64).to_le_bytes());
    out.extend_from_slice(&1u64.to_le_bytes());
    let mut moves = Vec::new();
    for (packed, list) in entries {
        out.extend_from_slice(&bytes_of_hex(packed));
        out.extend_from_slice(&(moves.len() as u64).to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&(list.len() as u16).to_le_bytes());
        for (mv, value, depth) in list {
            moves.extend_from_slice(&mv.to_le_bytes());
            moves.extend_from_slice(&value.to_le_bytes());
            moves.extend_from_slice(&depth.to_le_bytes());
        }
    }
    out.extend_from_slice(&moves);
    out
}

#[test]
fn a_ybb_book_answers_the_same_through_the_entry() {
    let dir = test_support::dir::temp_dir("book-golden-ybb");
    let state = BookState::new();
    let (info, info_json) = open(&state, &dir, "golden.ybb", &ybb_book());

    assert_eq!(
        info_json,
        json!({ "format": "yaneuraouYbb", "positionCount": 3, "droppedFields": 0 })
    );

    // 応手と回数の欄を持たない形式
    assert_eq!(
        lookup(&state, &info, "startpos"),
        json!([
            { "usiMove": "7g7f", "ponder": null, "value": 53, "depth": 40, "count": null },
            { "usiMove": "2g2f", "ponder": null, "value": 31, "depth": 38, "count": null },
        ])
    );
    assert_eq!(
        lookup(&state, &info, &EXCHANGED.replace(" 4", " 9")),
        json!([{ "usiMove": "8c8d", "ponder": null, "value": -20, "depth": 12, "count": null }])
    );
    assert_eq!(
        lookup(&state, &info, BOTH_HANDS_REORDERED),
        json!([{ "usiMove": "R*5e", "ponder": null, "value": 15, "depth": 20, "count": null }])
    );
    assert_eq!(lookup(&state, &info, NOT_IN_BOOK), json!([]));

    assert_eq!(
        walk(&state, &info, HIRATE, &["7g7f", "5e5d"]),
        json!([
            { "usiMove": "7g7f", "plies": 1, "stopped": "outOfBook" },
            { "usiMove": "5e5d", "plies": 0, "stopped": "brokenMove" },
        ])
    );
    // 進めた先の局面（持駒の付いた局面）を引き当てて、もう1手進む
    assert_eq!(
        walk(&state, &info, AFTER_3C3D, &["8h2b+"]),
        json!([{ "usiMove": "8h2b+", "plies": 2, "stopped": "outOfBook" }])
    );

    drop(state.close(info.handle).expect("閉じられるはず"));
    let _ = std::fs::remove_dir_all(&dir);
}
