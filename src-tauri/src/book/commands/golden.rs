use super::{lookup_inner, open_book_inner, walk_inner};
use crate::book::error::BookError;
use crate::book::session::BookState;
use crate::book::types::{BookInfo, LookupBookMovesInput, OpenBookInput, WalkBookLinesInput};
use serde_json::{json, Value};
use std::path::Path;

const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const AFTER_7G7F: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
const AFTER_3C3D: &str = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3";
const EXCHANGED: &str = "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 4";
const BOTH_HANDS: &str =
    "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b RG2Pb2gs2p 1";
const BOTH_HANDS_REORDERED: &str =
    "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b 2PGR2p2gsb 7";
const NOT_IN_BOOK: &str = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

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
    assert_eq!(lookup(&state, &info, "startpos"), hirate);
    assert_eq!(
        lookup(
            &state,
            &info,
            &format!("position sfen {}", HIRATE.replace(" 1", " 99"))
        ),
        hirate
    );
    assert_eq!(
        lookup(
            &state,
            &info,
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 5"
        ),
        json!([{ "usiMove": "8c8d", "ponder": null, "value": null, "depth": null, "count": null }])
    );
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

const NIFU: &str = "4k4/9/9/9/9/9/4P4/9/4K4 b P 1";
const AFTER_NIFU: &str = "4k4/9/9/9/4P4/9/4P4/9/4K4 w - 2";
const IN_CHECK: &str = "4k4/9/9/9/9/9/8P/4r4/4K4 b - 1";
const AFTER_LEAVING_CHECK: &str = "4k4/9/9/9/9/8P/9/4r4/4K4 w - 2";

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
    assert_eq!(
        walk(&state, &info, HIRATE, &["7g7fxyz"]),
        json!([{ "usiMove": "7g7fxyz", "plies": 1, "stopped": "outOfBook" }])
    );

    drop(state.close(info.handle).expect("閉じられるはず"));
    let _ = std::fs::remove_dir_all(&dir);
}

const HIRATE_PACKED: &str = "58a451220ceb67227e9653221caf447824c22b119e53221ceb6f223e9651220c";
const EXCHANGED_PACKED: &str = "59a451220ceb57227e9693241caf447824c22b119e53121ceb6f222ca344181e";
const BOTH_HANDS_PACKED: &str = "7c9b91140cab1458bc02e03802672200c09ae2fb07525846523000e743ce7b9f";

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

type Moves = &'static [(u16, i16, u16)];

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
    assert_eq!(
        walk(&state, &info, AFTER_3C3D, &["8h2b+"]),
        json!([{ "usiMove": "8h2b+", "plies": 2, "stopped": "outOfBook" }])
    );

    drop(state.close(info.handle).expect("閉じられるはず"));
    let _ = std::fs::remove_dir_all(&dir);
}
