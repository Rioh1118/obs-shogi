use std::path::PathBuf;

use oxshogi_book::BookMove;
use test_support::dir::temp_dir;

use super::*;
use crate::book::fixtures::{
    ybb, BOTH_HANDS_PACKED, EXCHANGED_PACKED, HIRATE, HIRATE_PACKED, M_7G7F,
};

const M_DROP_B_5E: u16 = 40 | (5 << 7) | (1 << 14);

fn opened(name: &str, bytes: &[u8]) -> (PathBuf, Result<YaneuraouYbb, BookError>) {
    let dir = temp_dir(name);
    let path = dir.join("book.ybb");
    std::fs::write(&path, bytes).expect("書けない");
    (dir, YaneuraouYbb::open(&path))
}

fn found(book: &YaneuraouYbb) -> Result<Vec<BookMove>, BookError> {
    let entry = book.find(&HIRATE.parse().expect("鍵")).map_err(explain)?;
    Ok(entry.map(|entry| entry.moves).unwrap_or_default())
}

#[test]
fn without_the_depth_flag_moves_have_no_depth() {
    let bytes = ybb(
        &[(HIRATE_PACKED, &[(M_7G7F, 7, 0), (M_DROP_B_5E, -7, 0)])],
        false,
    );
    let (dir, reader) = opened("ybb-no-depth", &bytes);
    let moves = found(&reader.expect("開ける")).expect("引ける");
    let _ = std::fs::remove_dir_all(&dir);

    assert_eq!(
        moves
            .into_iter()
            .map(|m| (m.usi_move, m.ponder, m.value, m.depth, m.count))
            .collect::<Vec<_>>(),
        [
            ("7g7f".to_string(), None, Some(7), None, None),
            ("B*5e".to_string(), None, Some(-7), None, None)
        ]
    );
}

#[test]
fn a_broken_file_is_reported_as_broken_content() {
    let good = ybb(&[(HIRATE_PACKED, &[(M_7G7F, 1, 1)])], true);
    let mut bad_magic = good.clone();
    bad_magic[0] = b'X';
    let mut unknown_flag = good.clone();
    unknown_flag[24] = 2;
    let mut too_many = good.clone();
    too_many[16..24].copy_from_slice(&1000u64.to_le_bytes());
    for (name, bytes, what) in [
        ("short", good[..10].to_vec(), "先頭の情報が足りません"),
        ("magic", bad_magic, "先頭の識別子が異なります"),
        ("flag", unknown_flag, "対応していないフラグがあります"),
        ("index", too_many, "索引がファイルに収まりません"),
    ] {
        let (dir, reader) = opened(&format!("ybb-broken-{name}"), &bytes);
        let _ = std::fs::remove_dir_all(&dir);
        let Err(err) = reader else {
            panic!("{name}: 開けてしまった");
        };
        assert_eq!(err.code(), BookErrorCode::InvalidContent, "{name}");
        assert!(err.message().contains(what), "{name}: {}", err.message());
        assert!(
            err.message().ends_with("ください。"),
            "{name}: {}",
            err.message()
        );
    }

    let offset_at = 32 + 32;
    let mut far = good.clone();
    far[offset_at..offset_at + 8].copy_from_slice(&(1u64 << 63).to_le_bytes());
    let mut farthest = good.clone();
    farthest[offset_at..offset_at + 8].copy_from_slice(&(u64::MAX - 100).to_le_bytes());
    let bad_square = ybb(&[(HIRATE_PACKED, &[(127, 1, 1)])], true);
    let unsorted = ybb(
        &[
            (BOTH_HANDS_PACKED, &[(M_7G7F, 1, 1)]),
            (EXCHANGED_PACKED, &[(M_7G7F, 1, 1)]),
            (HIRATE_PACKED, &[(M_7G7F, 1, 1)]),
        ],
        true,
    );
    for (name, bytes, what) in [
        (
            "cut",
            good[..good.len() - 2].to_vec(),
            "指し手の位置がファイルの外です",
        ),
        ("square", bad_square, "読み込めない指し手があります"),
        ("far", far, "指し手の位置がファイルの外です"),
        ("farthest", farthest, "指し手の位置がファイルの外です"),
        ("unsorted", unsorted, "索引が順番に並んでいません"),
    ] {
        let (dir, reader) = opened(&format!("ybb-broken-moves-{name}"), &bytes);
        let err = found(&reader.expect("頭は読める")).expect_err("壊れている");
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(err.code(), BookErrorCode::InvalidContent, "{name}");
        assert!(err.message().contains(what), "{name}: {}", err.message());
    }
}
