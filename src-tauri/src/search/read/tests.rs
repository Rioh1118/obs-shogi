use std::path::Path;

use super::*;
use crate::kifu::format::KifuFormat;
use crate::search::message::SCREEN_MESSAGE_LIMIT;
use crate::search::read::content::moves_played;
use crate::search::read::encoding::{can_be_named, describe, Evidence, Unparsable};
use crate::search::read::failure::RecordError;
use encoding_rs::{Encoding, EUC_JP, ISO_2022_JP, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8};
use oxshogi::{detect_declared_encoding, import_kif, RecordMetadataKey, TextEncoding};
use test_support::dir::temp_dir;
use test_support::kifu::{one_move_kif, HANDICAPS};

const OTHER_ENCODINGS: [TextEncoding; 4] = [
    TextEncoding::Utf16Le,
    TextEncoding::Utf16Be,
    TextEncoding::EucJp,
    TextEncoding::Iso2022Jp,
];

fn moves_len(record: &Record) -> usize {
    let mut count = 1;
    let mut node = record.first().next();
    while let Some(current) = node {
        count += 1;
        node = current.next();
    }
    count
}

fn read_as(path: &Path, format: KifuFormat) -> Result<KifuContent, ScreenMessage> {
    read_kifu(&KifuFile {
        path: path.to_path_buf(),
        format,
        size: 0,
        mtime_ms: 0,
    })
}

fn read_record(path: &Path, format: KifuFormat) -> Result<Record, ScreenMessage> {
    match read_as(path, format)? {
        KifuContent::Record(record) => Ok(*record),
        KifuContent::Nothing { .. } => panic!("題材に索引へ入れる局面が無い"),
    }
}

const BROKEN_MOVE: &str = "   2 ５五歩(56)";
const BROKEN_MOVE_NAMED: &str = "５五歩(56)";

fn header_values(record: &Record) -> impl Iterator<Item = &str> {
    let metadata = record.metadata();
    metadata
        .standard_metadata_keys()
        .filter_map(|key| metadata.standard_metadata(key))
        .chain(
            metadata
                .custom_metadata_keys()
                .filter_map(|key| metadata.custom_metadata(key)),
        )
}

fn hirate_kif() -> String {
    one_move_kif("平手")
}

#[test]
fn encodings_other_than_utf8_and_shift_jis_are_read() {
    let dir = temp_dir("encoding");
    let hirate = hirate_kif();

    for (label, enc) in [
        ("eucjp", EUC_JP),
        ("iso2022", ISO_2022_JP),
        ("utf16le", UTF_16LE),
        ("utf16be", UTF_16BE),
    ] {
        let bytes: Vec<u8> = if enc == UTF_16LE || enc == UTF_16BE {
            hirate
                .encode_utf16()
                .flat_map(|u| {
                    if enc == UTF_16LE {
                        u.to_le_bytes()
                    } else {
                        u.to_be_bytes()
                    }
                })
                .collect()
        } else {
            let (cow, _, had_errors) = enc.encode(&hirate);
            assert!(!had_errors, "{label} へ encode できること");
            cow.into_owned()
        };

        let path = dir.join(format!("{label}.kif"));
        fs::write(&path, &bytes).expect("書き出し");

        let record = read_record(&path, KifuFormat::Kif)
            .unwrap_or_else(|e| panic!("{label} が読めない: {e}"));
        assert_eq!(moves_len(&record), 2, "{label} の指し手数");
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_readable_file_the_parser_rejects_keeps_the_crates_reason() {
    let dir = temp_dir("reason");
    let path = dir.join("unknown-word.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    let (bytes, _, _) = SHIFT_JIS.encode(&text);
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains(BROKEN_MOVE_NAMED),
        "読めなかった語を指していない: {message}"
    );
    for enc in OTHER_ENCODINGS {
        assert!(
            !message.to_lowercase().contains(&enc.name().to_lowercase()),
            "総当たりの失敗が理由を埋めている（{}）: {message}",
            enc.name()
        );
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_file_no_encoding_can_decode_lists_what_was_tried() {
    let dir = temp_dir("undecodable");
    let path = dir.join("binary.kif");
    fs::write(&path, [0xFDu8, 0xFF, 0xFD, 0xFF, 0xFD]).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    for enc in OTHER_ENCODINGS {
        assert!(
            message.contains(enc.name()),
            "試した文字コード {} が出ていない: {message}",
            enc.name()
        );
    }
    assert!(
        !message.to_lowercase().starts_with("decode error"),
        "クレートの英語が文頭に出ている: {message}"
    );
    assert!(
        message.contains("棋譜ではないファイルに"),
        "案内が刈られて消えた: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_csa_with_broken_values_is_read_not_a_panic() {
    let dir = temp_dir("csa");

    let path = dir.join("桁あふれの消費時間.csa");
    fs::write(
        &path,
        "V2.2\nPI\n+\n+7776FU\nT99999999999999999999\n%TORYO\n",
    )
    .expect("書き出し");
    let record = read_record(&path, KifuFormat::Csa).expect("消費時間が壊れていても対局は読める");
    assert_eq!(moves_len(&record), 3, "桁あふれの後ろの手を落とした");

    let path = dir.join("存在しない日付.csa");
    fs::write(
        &path,
        "V2.2\n$START_TIME:2004/02/30 10:30:00\nPI\n+\n+7776FU\n%TORYO\n",
    )
    .expect("書き出し");
    let record = read_record(&path, KifuFormat::Csa).expect("日付が壊れていても対局は読める");
    assert_eq!(
        record
            .metadata()
            .standard_metadata(RecordMetadataKey::StartDatetime),
        Some("2004/02/30 10:30:00"),
        "書かれた日付を残していない"
    );

    let ok_path = dir.join("ok.csa");
    fs::write(&ok_path, "V2.2\nPI\n+\n+7776FU\n%TORYO\n").expect("書き出し");
    let record = read_record(&ok_path, KifuFormat::Csa).expect("正常な CSA が読めること");
    assert_eq!(moves_len(&record), 3, "指し手数");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_file_that_decodes_but_does_not_parse_says_which_line() {
    let dir = temp_dir("decoded-but-unparsable");
    let path = dir.join("eucjp-bad-line.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    let (bytes, _, had_errors) = EUC_JP.encode(&text);
    assert!(!had_errors, "EUC-JP へ encode できること");
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains("EUC-JP"),
        "どの文字コードで読めたかを言っていない: {message}"
    );
    assert!(
        message.contains(BROKEN_MOVE_NAMED),
        "読めなかった語を指していない: {message}"
    );
    assert!(
        !message.contains("UTF-16LE"),
        "試した文字コードを並べて理由を埋めている: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_iso2022jp_file_is_not_explained_by_the_shift_jis_garbage() {
    let dir = temp_dir("iso2022-bad");
    let path = dir.join("bad-line.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    let (bytes, _, had_errors) = ISO_2022_JP.encode(&text);
    assert!(!had_errors, "ISO-2022-JP へ encode できること");
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains("ISO-2022-JP"),
        "ISO-2022-JP と分かっていない: {message}"
    );
    assert!(
        message.contains(BROKEN_MOVE_NAMED),
        "化けた行のほうを名指ししている: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_utf16be_file_is_not_called_utf16le() {
    let dir = temp_dir("utf16be-bad");
    let path = dir.join("bad-line.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    let mut bytes = vec![0xFEu8, 0xFF];
    bytes.extend(text.encode_utf16().flat_map(u16::to_be_bytes));
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains("UTF-16BE"),
        "バイト順を取り違えている: {message}"
    );
    assert!(
        message.contains(BROKEN_MOVE_NAMED),
        "読めなかった語を指していない: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

fn to_utf16(text: &str, little_endian: bool) -> Vec<u8> {
    text.encode_utf16()
        .flat_map(|u| {
            if little_endian {
                u.to_le_bytes()
            } else {
                u.to_be_bytes()
            }
        })
        .collect()
}

#[test]
fn only_a_real_marker_names_an_encoding() {
    let kif = hirate_kif();
    let sjis = SHIFT_JIS.encode(&kif).0.into_owned();

    let cases: Vec<(&str, Vec<u8>, Option<&'static Encoding>)> = vec![
        ("空", vec![], None),
        ("1バイト", vec![b'a'], None),
        ("Shift_JIS", sjis.clone(), None),
        (
            "Shift_JIS + NUL 1つ",
            {
                let mut v = sjis.clone();
                v.push(0);
                v
            },
            None,
        ),
        (
            "Shift_JIS + NUL 16個",
            {
                let mut v = sjis.clone();
                v.extend(std::iter::repeat_n(0u8, 16));
                v
            },
            None,
        ),
        ("BOM の無い UTF-16LE", to_utf16(&kif, true), None),
        ("BOM の無い UTF-16BE", to_utf16(&kif, false), None),
        (
            "UTF-8 の BOM",
            vec![0xEF, 0xBB, 0xBF, b'a'],
            Some(encoding_rs::UTF_8),
        ),
        ("UTF-16LE の BOM", vec![0xFF, 0xFE, b'a', 0], Some(UTF_16LE)),
        ("UTF-16BE の BOM", vec![0xFE, 0xFF, 0, b'a'], Some(UTF_16BE)),
        (
            "ISO-2022-JP のエスケープ（途中）",
            ISO_2022_JP
                .encode(&format!("#KIF version=2.0\n{kif}"))
                .0
                .into_owned(),
            Some(ISO_2022_JP),
        ),
        ("ESC ( B だけ", b"#KIF\x1b(B\n".to_vec(), None),
        ("ESC ( J だけ", b"#KIF\x1b(J\n".to_vec(), None),
        (
            "ESC $ B だけ",
            b"#KIF\x1b$B\x24\x22\n".to_vec(),
            Some(ISO_2022_JP),
        ),
        (
            "ESC $ B があって 8bit も混じる",
            b"#KIF\x1b$B\x24\x22\xFF\n".to_vec(),
            Some(ISO_2022_JP),
        ),
    ];

    for (label, bytes, expected) in cases {
        assert_eq!(
            detect_declared_encoding(&bytes).map(|e| e.name()),
            expected.map(|e| e.name()),
            "{label}"
        );
    }
}

#[test]
fn a_garbled_or_ascii_only_read_does_not_claim_an_encoding() {
    let japanese = SHIFT_JIS.encode(&hirate_kif()).0.into_owned();
    let ascii = b"V2.2\nPI\n+\n".to_vec();
    let mut utf16 = vec![0xFF, 0xFE];
    utf16.extend(to_utf16(&hirate_kif(), true));

    let plain = Evidence::of(&japanese);
    assert!(can_be_named(TextEncoding::EucJp, &plain, false));
    assert!(!can_be_named(TextEncoding::Utf16Le, &plain, false));
    assert!(!can_be_named(TextEncoding::Iso2022Jp, &plain, false));

    assert!(!can_be_named(
        TextEncoding::EucJp,
        &Evidence::of(&ascii),
        false
    ));

    let marked = Evidence::of(&utf16);
    assert!(can_be_named(TextEncoding::Utf16Le, &marked, false));
    assert!(!can_be_named(TextEncoding::Utf16Le, &marked, true));
}

#[test]
fn a_non_kifu_ascii_file_is_not_blamed_on_an_encoding() {
    let dir = temp_dir("ascii-not-kifu");
    let path = dir.join("actually-csa.kif");
    fs::write(&path, "V2.2\nPI\n+\n+7776FU\n%TORYO\n").expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        !message.contains("EUC-JP としては読めた"),
        "文字コードのせいにしている: {message}"
    );
    assert!(
        message.contains("拡張子が中身と合っているか"),
        "拡張子を確認する案内が無い: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn one_stray_nul_does_not_turn_a_shift_jis_kifu_into_utf16() {
    let dir = temp_dir("stray-nul");
    let path = dir.join("trailing-nul.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    let mut bytes = SHIFT_JIS.encode(&text).0.into_owned();
    bytes.push(0);
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        !message.contains("UTF-16"),
        "NUL 1つで UTF-16 と決めつけている: {message}"
    );
    assert!(
        message.contains(BROKEN_MOVE_NAMED),
        "読めなかった語を指していない: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_shift_jis_kifu_with_one_broken_byte_keeps_its_moves() {
    let dir = temp_dir("one-broken-byte");
    let moves =
        "手数----指手---------消費時間--\n   1 ７六歩(77)\n   2 ３四歩(33)\n   3 ２六歩(27)\n";
    for (name, head) in [
        ("ascii-colon", "先手:山田\n"),
        ("comment-first", "*序盤の研究\n"),
        ("zenkaku-colon", "先手：山田\n"),
    ] {
        let path = dir.join(format!("{name}.kif"));
        let mut bytes = SHIFT_JIS
            .encode(&format!("{head}手合割：平手\n{moves}"))
            .0
            .into_owned();
        bytes.push(0x82);
        fs::write(&path, &bytes).expect("書き出し");

        let record =
            read_record(&path, KifuFormat::Kif).unwrap_or_else(|e| panic!("{name}: 読めない: {e}"));
        assert_eq!(moves_played(&record), 3, "{name}: 指し手が残っていない");
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_truncated_file_is_reported_as_truncated() {
    let dir = temp_dir("truncated");
    let path = dir.join("cut.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    let mut bytes = vec![0xFFu8, 0xFE];
    bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
    bytes.pop();
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains("切れて"),
        "切れていることを言っていない: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_bomless_utf16_file_is_not_read_with_the_wrong_byte_order() {
    let dir = temp_dir("bomless-byte-order");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());

    for (label, little_endian) in [("le", true), ("be", false)] {
        let path = dir.join(format!("{label}.kif"));
        fs::write(&path, to_utf16(&text, little_endian)).expect("書き出し");

        let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "{label}: バイト順を取り違えた読み方を出している: {message}"
        );
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_bomless_utf16_file_still_reports_the_line() {
    let dir = temp_dir("bomless-utf16");
    let path = dir.join("bomless.kif");
    let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
    fs::write(&path, to_utf16(&text, true)).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains(BROKEN_MOVE_NAMED),
        "読めなかった語を捨てている: {message}"
    );
    assert!(
        !message.contains("棋譜ではないファイル"),
        "棋譜なのに棋譜でないと言っている: {message}"
    );
    assert!(
        message.contains("その行を直すか"),
        "次に何をすればよいかを言っていない: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_truncated_iso2022jp_file_is_reported_as_truncated() {
    let dir = temp_dir("truncated-iso2022");
    let path = dir.join("cut.kif");
    let text = format!("{}{BROKEN_MOVE}\n*切れた\n", hirate_kif());
    let mut bytes = ISO_2022_JP.encode(&text).0.into_owned();
    bytes.truncate(bytes.len() - 2);
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains("切れて"),
        "切れていることを言っていない: {message}"
    );
    assert!(
        !message.contains('\u{1b}'),
        "化けた行をそのまま出している: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_move_that_does_not_fit_the_position_is_not_blamed_on_the_encoding() {
    let dir = temp_dir("bad-move");
    let path = dir.join("empty-source.jkf");
    let text = r#"{"header":{},"moves":[{},{"move":{"from":{"x":5,"y":6},"to":{"x":5,"y":5},"piece":"FU","color":0}}]}"#;
    fs::write(&path, text).expect("書き出し");

    let err = read_record(&path, KifuFormat::Jkf).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.contains("invalid move"),
        "どの手かが消えている: {message}"
    );
    assert!(
        message.contains("局面に合いません"),
        "利用者の言葉になっていない: {message}"
    );
    assert!(
        !message.contains("文字コード"),
        "文字コードの話にすり替わっている: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_file_with_one_broken_byte_is_still_read() {
    let dir = temp_dir("lossy");
    let text = format!("*コメント\n{}", hirate_kif());

    for (label, encoded) in [
        ("utf-8", text.clone().into_bytes()),
        ("shift_jis", SHIFT_JIS.encode(&text).0.into_owned()),
        ("euc-jp", EUC_JP.encode(&text).0.into_owned()),
    ] {
        let mut bytes = encoded;
        let at = bytes.len() / 4;
        bytes[at] = 0xFD;

        let path = dir.join(format!("{label}.kif"));
        fs::write(&path, &bytes).expect("書き出し");

        let record = read_record(&path, KifuFormat::Kif)
            .unwrap_or_else(|e| panic!("{label} が読めない: {e}"));
        assert_eq!(moves_len(&record), 2, "{label} の指し手が落ちた");
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_empty_file_is_rejected_but_a_moveless_kifu_is_not() {
    let dir = temp_dir("empty");

    let cases: [(&str, Vec<u8>); 20] = [
        ("empty", vec![]),
        ("whitespace", b"\n\n   \n".to_vec()),
        ("utf8-bom-only", vec![0xEF, 0xBB, 0xBF]),
        ("utf16le-bom-only", vec![0xFF, 0xFE]),
        ("utf16be-bom-only", vec![0xFE, 0xFF]),
        (
            "utf16le-whitespace",
            vec![0xFF, 0xFE, 0x0A, 0x00, 0x20, 0x00],
        ),
        ("zenkaku-utf8", "　".as_bytes().to_vec()),
        ("zenkaku-utf8-lines", "　　　\n".as_bytes().to_vec()),
        ("zenkaku-sjis", vec![0x81, 0x40]),
        ("zenkaku-sjis-nl", vec![0x81, 0x40, 0x0A]),
        ("bom-then-zenkaku", {
            let mut v = vec![0xEF, 0xBB, 0xBF];
            v.extend("　".as_bytes());
            v
        }),
        ("nbsp-utf8", "\u{00A0}".as_bytes().to_vec()),
        ("utf16le-zenkaku", vec![0xFF, 0xFE, 0x00, 0x30]),
        ("eucjp-zenkaku", vec![0xA1, 0xA1]),
        ("iso2022-zenkaku", b"\x1b$B\x21\x21\x1b(B".to_vec()),
        ("bomless-utf16le-space", vec![0x20, 0x00]),
        ("bomless-utf16be-space", vec![0x00, 0x20]),
        (
            "bomless-utf16le-nl-space",
            vec![0x0A, 0x00, 0x20, 0x00, 0x0A, 0x00],
        ),
        ("bomless-utf16le-zenkaku", vec![0x00, 0x30]),
        (
            "hirate-only",
            "手合割：平手\n手数----指手---------消費時間--\n"
                .as_bytes()
                .to_vec(),
        ),
    ];
    for (label, body) in cases {
        let path = dir.join(format!("{label}.kif"));
        fs::write(&path, &body).expect("書き出し");
        let outcome = read_as(&path, KifuFormat::Kif)
            .unwrap_or_else(|e| panic!("{label} が読めなかった扱いになっている: {e}"));
        let KifuContent::Nothing { looks_intentional } = outcome else {
            panic!("{label} を弾いていない");
        };
        let intentional_by_design = label == "hirate-only";
        assert_eq!(
            looks_intentional, intentional_by_design,
            "{label} の「空なのが正しい姿か」が違う"
        );
    }

    let moveless = dir.join("moveless.kif");
    let (bytes, _, _) =
        SHIFT_JIS.encode("先手：山田\n後手：田中\n手数----指手---------消費時間--\n");
    fs::write(&moveless, &bytes).expect("書き出し");
    let record = read_record(&moveless, KifuFormat::Kif).expect("0手の棋譜は読めること");
    assert_eq!(moves_len(&record), 1, "初期局面だけのはず");

    let handicap = dir.join("handicap.kif");
    let (bytes, _, _) = SHIFT_JIS.encode("手合割：香落ち\n");
    fs::write(&handicap, &bytes).expect("書き出し");
    read_record(&handicap, KifuFormat::Kif).expect("手合割だけの棋譜は読めること");

    let note = dir.join("note.kif");
    let (bytes, _, _) = SHIFT_JIS.encode("*この局面から考える\n");
    fs::write(&note, &bytes).expect("書き出し");
    read_record(&note, KifuFormat::Kif).expect("コメントだけの棋譜は読めること");

    let mate = dir.join("mate.kif");
    let (bytes, _, _) = SHIFT_JIS.encode(BOARD_ONLY_KIF);
    fs::write(&mate, &bytes).expect("書き出し");
    let board = read_record(&mate, KifuFormat::Kif).expect("盤面だけの棋譜は読めること");
    assert_ne!(
        *board.initial_position(),
        oxshogi::Position::new(),
        "盤面が読めていない題材になっている"
    );

    let custom = dir.join("custom-header.kif");
    let (bytes, _, _) = SHIFT_JIS.encode("研究テーマ：角換わり\n");
    fs::write(&custom, &bytes).expect("書き出し");
    let record =
        read_record(&custom, KifuFormat::Kif).expect("決まった語でない見出しを落としている");
    assert!(
        record.metadata().standard_metadata_keys().next().is_none(),
        "決まった語の欄に入る題材になっている"
    );

    let path = dir.join("special-only.jkf");
    fs::write(&path, r#"{"header":{},"moves":[{},{"special":"TORYO"}]}"#).expect("書き出し");
    let Ok(KifuContent::Nothing { .. }) = read_as(&path, KifuFormat::Jkf) else {
        panic!("特殊な手だけの記録を索引に入れている");
    };

    let path = dir.join("move-only-in-a-fork.kif");
    let (bytes, _, _) = SHIFT_JIS
        .encode("手数----指手---------消費時間--\n   1 投了\n\n変化：1手\n   1 ７六歩(77)\n");
    fs::write(&path, &bytes).expect("書き出し");
    read_record(&path, KifuFormat::Kif).expect("変化の中の手を落としている");

    fs::remove_dir_all(&dir).ok();
}

const BOARD_ONLY_KIF: &str = "後手の持駒：なし
  ９ ８ ７ ６ ５ ４ ３ ２ １
+---------------------------+
| ・ ・ ・ ・v玉 ・ ・ ・ ・|一
| ・ ・ ・ ・ ・ ・ ・ ・ ・|二
| ・ ・ ・ ・ ・ ・ ・ ・ ・|三
| ・ ・ ・ ・ ・ ・ ・ ・ ・|四
| ・ ・ ・ ・ ・ ・ ・ ・ ・|五
| ・ ・ ・ ・ ・ ・ ・ ・ ・|六
| ・ ・ ・ ・ ・ ・ ・ ・ ・|七
| ・ ・ ・ ・ ・ ・ ・ ・ ・|八
| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九
+---------------------------+
先手の持駒：金二
";

#[test]
fn a_kifu_this_app_just_created_is_never_called_broken() {
    use crate::kifu::text::to_text;

    let dir = temp_dir("just-created");

    let blank: oxshogi::Jkf =
        serde_json::from_str(r#"{"header":{},"initial":{"preset":"HIRATE"},"moves":[{}]}"#)
            .expect("新規作成の既定の JKF");

    for (ext, kind) in [
        ("kif", KifuFormat::Kif),
        ("ki2", KifuFormat::Ki2),
        ("csa", KifuFormat::Csa),
        ("jkf", KifuFormat::Jkf),
    ] {
        let path = dir.join(format!("新規.{ext}"));
        let format = KifuFormat::of_path(&path).expect("棋譜の拡張子");
        let content = to_text(&blank, format)
            .unwrap_or_else(|e| panic!("{ext}: 新規作成の既定を本文にできない: {e:?}"));
        assert!(!content.is_empty(), "{ext}: 0バイトのファイルを作っている");
        fs::write(&path, &content).expect("書き出し");

        read_as(&path, kind)
            .unwrap_or_else(|e| panic!("{ext}: 作ったばかりの棋譜を壊れていると言っている: {e}"));
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_huge_one_line_file_does_not_put_its_contents_in_the_message() {
    let dir = temp_dir("huge-line");
    let path = dir.join("one-line.kif");
    let mut bytes = vec![b'x'; 200_000];
    bytes[10] = 0;
    fs::write(&path, &bytes).expect("書き出し");

    let err = read_record(&path, KifuFormat::Kif).expect_err("読めないこと");
    let message = err.to_string();
    assert!(
        message.chars().count() < 1_000,
        "文言が刈られていない: {} 文字",
        message.chars().count()
    );
    assert!(
        !message.contains('\0'),
        "制御文字がそのまま入っている: {message:?}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn describe_prefers_the_more_certain_reason() {
    let plain = Evidence::of(&SHIFT_JIS.encode(&hirate_kif()).0);
    let mut bom_utf16 = vec![0xFFu8, 0xFE];
    bom_utf16.extend(to_utf16(&hirate_kif(), true));
    let garbled = Evidence::of(&{
        let mut v = bom_utf16.clone();
        v.pop();
        v
    });

    let kif_reason = |blank_lines: usize| {
        let text = format!("{}{}\n", "\n".repeat(blank_lines), BROKEN_MOVE);
        RecordError::Kakinoki(import_kif(&text).expect_err("題材の行を断ること"))
    };
    let named = || {
        Some(Unparsable {
            encoding: Some("EUC-JP"),
            error: kif_reason(3),
        })
    };
    let anonymous = || {
        Some(Unparsable {
            encoding: None,
            error: kif_reason(4),
        })
    };
    let skipped = || {
        Some(Unparsable {
            encoding: None,
            error: RecordError::NothingRecognised {
                line_number: 6,
                text: "SKIPPED".to_owned(),
            },
        })
    };
    let nothing = || RecordError::NothingRecognised {
        line_number: 1,
        text: "NOTHING".to_owned(),
    };

    let message = describe(kif_reason(8), &garbled, named());
    assert!(message.contains("切れて"), "1 が負けた: {message}");

    let message = describe(kif_reason(8), &plain, named());
    assert!(message.contains("line 4"), "2 が 4 に負けた: {message}");

    let message = describe(kif_reason(8), &plain, anonymous());
    assert!(
        message.contains("line 9"),
        "名乗れない候補が勝った: {message}"
    );

    let message = describe(nothing(), &plain, anonymous());
    assert!(message.contains("line 5"), "4 が使われていない: {message}");
    let message = describe(nothing(), &plain, skipped());
    assert!(
        message.contains("NOTHING"),
        "飛ばしただけの候補を使った: {message}"
    );

    let message = describe(RecordError::Undecodable, &plain, anonymous());
    assert!(message.contains("line 5"), "5 が使われていない: {message}");

    let message = describe(RecordError::Undecodable, &plain, None);
    assert!(
        message.contains("UTF-16LE"),
        "6 が使われていない: {message}"
    );
}

#[test]
fn a_file_that_cannot_be_opened_says_why_in_every_format() {
    let dir = temp_dir("unreadable");
    let kinds = [
        ("kif", KifuFormat::Kif),
        ("ki2", KifuFormat::Ki2),
        ("csa", KifuFormat::Csa),
        ("jkf", KifuFormat::Jkf),
    ];

    for (label, kind) in kinds {
        let missing = dir.join(format!("missing.{label}"));
        let err = read_record(&missing, kind)
            .err()
            .unwrap_or_else(|| panic!("{label}: 無いファイルが読めた"));
        assert!(
            err.to_string().contains("無くなりました"),
            "{label}: 無いことを言っていない: {err}"
        );

        #[cfg(unix)]
        {
            let denied = dir.join(format!("denied.{label}"));
            fs::write(&denied, b"x").expect("書き出し");
            let mut perms = fs::metadata(&denied).expect("metadata").permissions();
            std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o000);
            fs::set_permissions(&denied, perms).expect("chmod");

            let err = read_record(&denied, kind)
                .err()
                .unwrap_or_else(|| panic!("{label}: 読めない権限で読めた"));
            assert!(
                err.to_string().contains("権限"),
                "{label}: 権限のことを言っていない: {err}"
            );
        }
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_jkf_without_an_initial_board_fails_in_the_users_words() {
    let dir = temp_dir("jkf-no-board");
    let path = dir.join("no-board.jkf");
    fs::write(
        &path,
        r#"{"header":{},"initial":{"preset":"OTHER"},"moves":[{}]}"#,
    )
    .expect("書き出し");

    let message = read_record(&path, KifuFormat::Jkf)
        .expect_err("開始局面の無い棋譜が通った")
        .to_string();
    assert!(
        !message.starts_with("failed to") && !message.starts_with("at line"),
        "内部の英語がそのまま画面に出る: {message}"
    );
    assert!(
        message.contains("検索に出ません"),
        "何を失ったかを言っていない: {message}"
    );
    assert!(
        message.contains("ください"),
        "次に何をすればよいかが無い: {message}"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_file_too_large_to_be_a_kifu_is_refused_before_it_is_read() {
    let dir = temp_dir("too-large");

    let path = dir.join("huge.kif");
    let mut body = hirate_kif().into_bytes();
    body.resize(SIZE_LIMIT as usize + 1, b' ');
    fs::write(&path, &body).expect("書き出し");

    let Err(err) = read_record(&path, KifuFormat::Kif) else {
        panic!("上限を超えたファイルを読んでしまった");
    };
    assert!(
        err.to_string().contains("大きすぎます"),
        "理由が大きさでない: {err}"
    );

    assert!(
        !refuse_too_large(SIZE_LIMIT).is_err(),
        "上限ちょうどを断った"
    );
    assert!(
        refuse_too_large(SIZE_LIMIT + 1).is_err(),
        "上限の1つ上を通した"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_shift_jis_csa_is_read() {
    let dir = temp_dir("sjis-csa");
    let path = dir.join("対局.csa");
    let (bytes, _, _) = SHIFT_JIS.encode("V2.2\nN+山田太郎\nPI\n+\n+7776FU\n");
    fs::write(&path, &bytes).expect("書き出し");

    let record = read_record(&path, KifuFormat::Csa).expect("Shift_JIS の CSA が読めること");
    assert!(
        header_values(&record).any(|v| v == "山田太郎"),
        "Shift_JIS の対局者名が化けている: {:?}",
        header_values(&record).collect::<Vec<_>>()
    );
    assert_eq!(moves_len(&record), 2, "指し手が読めていない");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_csa_is_read_in_the_encodings_the_crate_skips() {
    let dir = temp_dir("csa-encodings");
    let body = "V2.2\nN+山田太郎\nN-田中一郎\n$EVENT:研究会\nPI\n+\n+7776FU\n";

    let utf16 = |big: bool| -> Vec<u8> {
        body.encode_utf16()
            .flat_map(|u| {
                let [a, b] = if big {
                    u.to_be_bytes()
                } else {
                    u.to_le_bytes()
                };
                [a, b]
            })
            .collect()
    };

    let cases: [(&str, Vec<u8>); 3] = [
        ("euc-jp", EUC_JP.encode(body).0.into_owned()),
        ("utf16le", utf16(false)),
        ("utf16be", utf16(true)),
    ];

    for (name, bytes) in cases {
        let path = dir.join(format!("{name}.csa"));
        fs::write(&path, &bytes).expect("書き出し");

        let record = read_record(&path, KifuFormat::Csa)
            .unwrap_or_else(|e| panic!("{name} の CSA が読めない: {e}"));
        assert!(
            header_values(&record).any(|v| v == "山田太郎"),
            "{name}: 対局者名が化けている: {:?}",
            header_values(&record).collect::<Vec<_>>()
        );
        assert_eq!(moves_len(&record), 2, "{name}: 指し手が読めていない");
    }

    fs::remove_dir_all(&dir).ok();
}

const BOARD_ONLY_CSA: &str = "P1 *  *  *  *  * -OU *  *  * \nP2 *  *  *  *  *  *  *  *  * \n\
P3 *  *  *  *  *  *  *  *  * \nP4 *  *  *  *  *  *  *  *  * \n\
P5 *  *  *  *  *  *  *  *  * \nP6 *  *  *  *  *  *  *  *  * \n\
P7 *  *  *  *  *  *  *  *  * \nP8 *  *  *  *  *  *  *  *  * \n\
P9 *  *  *  * +OU *  *  *  * ";

#[test]
fn the_index_and_the_viewer_decode_a_kifu_to_the_same_text() {
    let dir = temp_dir("same-text");
    let kifu = "V2.2\nN+山田太郎\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

    for enc in [UTF_8, EUC_JP, SHIFT_JIS, ISO_2022_JP, UTF_16LE, UTF_16BE] {
        let name = enc.name();
        let path = dir.join(format!("{name}.csa"));
        fs::write(&path, enc.encode(kifu).0.as_ref()).expect("書き出し");

        let record = read_record(&path, KifuFormat::Csa)
            .unwrap_or_else(|e| panic!("{name}: 索引が読めない: {e}"));
        assert_eq!(moves_len(&record), 4, "{name}: 索引の手数が違う");

        let bytes = fs::read(&path).expect("読み直し");
        let decoded = oxshogi::decode_record_bytes(&bytes)
            .unwrap_or_else(|| panic!("{name}: 索引は読めたのに画面が断った"));
        assert_eq!(
            decoded.text,
            kifu,
            "{name}: 画面が違う文字列を見ている（{} として読まれた）",
            decoded.encoding.name()
        );
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_unreadable_file_is_told_what_it_costs() {
    let dir = temp_dir("csa-cost");

    for (name, capped_case, kind, ext, body, guidance) in [
        (
            "短い理由",
            false,
            KifuFormat::Csa,
            "csa",
            "V2.2\nPI\n+\n+5554FU\n%TORYO\n".to_owned(),
            "V2.2 のヘッダと手番行",
        ),
        (
            "上限を超える理由",
            true,
            KifuFormat::Kif,
            "kif",
            format!(
                "手合割：平手\n1 ５五歩(56){}\n",
                "ん".repeat(SCREEN_MESSAGE_LIMIT * 2)
            ),
            "その行を直すか",
        ),
        (
            "上限を超える JKF",
            true,
            KifuFormat::Jkf,
            "jkf",
            format!(
                "{{\"header\":{{}},\"moves\":\"{}\"}}",
                "7g7f ".repeat(SCREEN_MESSAGE_LIMIT)
            ),
            "元のアプリで書き出し直してください",
        ),
    ] {
        let path = dir.join(format!("{name}.{ext}"));
        fs::write(&path, &body).expect("書き出し");

        let Err(message) = read_as(&path, kind) else {
            panic!("{name}: 読めないはずの題材が読めた");
        };
        let message = message.to_string();
        assert!(
            message.ends_with("このファイルの局面は検索に出ません"),
            "{name}: 失うものを言っていない: {message}"
        );
        assert!(
            message.contains(guidance),
            "{name}: 案内が刈られて消えた: {message}"
        );
        if capped_case {
            assert!(
                message.chars().count() > SCREEN_MESSAGE_LIMIT,
                "{name}: 一文が上限の内側で刈られている: {}文字",
                message.chars().count()
            );
        }
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn what_the_viewer_refuses_the_index_refuses() {
    let dir = temp_dir("csa-viewer-refuses");
    let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";
    let board_csa = format!("V2.2\n{BOARD_ONLY_CSA}\n+\n+5958OU\n%TORYO\n");

    for (name, body) in [
        ("手番行の末尾に空白", whole.replace("\n+\n", "\n+ \n")),
        ("PI の末尾に空白", whole.replace("PI\n", "PI \n")),
        (
            "空きの升の直後に空白なしで駒",
            board_csa.replace(
                "P2 *  *  *  *  *  *  *  *  * ",
                "P2 *-HI *  *  *  *  * -KA * ",
            ),
        ),
    ] {
        let path = dir.join(format!("{name}.csa"));
        fs::write(&path, &body).expect("書き出し");

        let read = read_as(&path, KifuFormat::Csa);
        assert!(read.is_err(), "{name}: 画面で開けない形を索引に入れた");
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn what_the_viewer_opens_the_index_reads() {
    let dir = temp_dir("csa-viewer-bound");
    let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

    let board_csa = format!("V2.2\n{BOARD_ONLY_CSA}\n+\n+5958OU\n%TORYO\n");
    let first_rank = BOARD_ONLY_CSA.split('\n').next().expect("1段目");

    let mut board_trimmed = String::new();
    for line in BOARD_ONLY_CSA.split('\n') {
        board_trimmed.push_str(line.trim_end());
        board_trimmed.push('\n');
    }
    for (name, body) in [
        (
            "段の末尾に空白が1つ余る",
            board_csa.replace(first_rank, &format!("{first_rank} ")),
        ),
        (
            "段が7升で切れている",
            board_csa.replace(first_rank, "P1 *  *  *  *  *  *  *"),
        ),
        (
            "駒別の持駒行の末尾に空白",
            "V2.2\nPI\nP+00FU\nP-00KY\n+\n+7776FU\n%TORYO\n".replace("P+00FU\n", "P+00FU \n"),
        ),
        (
            "盤面の段の最後の空升の空白が消えている",
            format!("V2.2\n{}+\n+5958OU\n%TORYO\n", board_trimmed),
        ),
        (
            "2局目の手番行の末尾に空白",
            format!("{whole}/\nV2.2\nPI\n+ \n+2726FU\n%TORYO\n"),
        ),
        ("ファイル末尾に空白行", format!("{whole} \n\t\n")),
        (
            "盤面をカンマで繋いだ",
            format!(
                "V2.2\n{}\n+\n+5958OU\n-4142OU\n%TORYO\n",
                BOARD_ONLY_CSA.replace('\n', ",")
            ),
        ),
    ] {
        let path = dir.join(format!("{name}.csa").replace('/', "_"));
        fs::write(&path, &body).expect("書き出し");

        let record = read_record(&path, KifuFormat::Csa)
            .unwrap_or_else(|e| panic!("{name}: 画面で開ける形を索引が断った: {e}"));
        assert!(
            moves_len(&record) >= 2,
            "{name}: 手が読めていない: {}",
            moves_len(&record)
        );
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn csa_spelling_the_viewer_reads_is_read_and_an_unplayable_move_is_named() {
    let dir = temp_dir("csa-spelling");
    let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";
    let headerless = "V2.2\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

    type Wobble = (&'static str, &'static dyn Fn(&str) -> String);
    let readable: [Wobble; 5] = [
        ("1手目の末尾に空白", &|s: &str| {
            s.replace("+7776FU\n", "+7776FU \n")
        }),
        ("2手目の末尾に空白", &|s: &str| {
            s.replace("-3334FU\n", "-3334FU \n")
        }),
        ("手のあとにタブ", &|s: &str| {
            s.replace("+7776FU\n", "+7776FU\t\n")
        }),
        ("アポストロフィだけの行", &|s: &str| {
            s.replace("-3334FU\n", "'\n-3334FU\n")
        }),
        ("最後の行の改行なし", &|s: &str| {
            s.trim_end().to_owned()
        }),
    ];

    for (base_name, base) in [("ヘッダあり", whole), ("ヘッダなし", headerless)] {
        for (wobble, apply) in
            std::iter::once::<Wobble>(("そのまま", &|s: &str| s.to_owned())).chain(readable)
        {
            let name = format!("{base_name}/{wobble}");
            let path = dir.join(format!("{name}.csa").replace('/', "_"));
            fs::write(&path, apply(base)).expect("書き出し");

            let record = read_record(&path, KifuFormat::Csa)
                .unwrap_or_else(|e| panic!("{name}: 画面が読む綴りを断った: {e}"));
            assert_eq!(moves_len(&record), 4, "{name}: 全部読めていない");
        }

        let path = dir.join(format!("skipped-{base_name}.csa"));
        let body = base.replace("-3334FU\n", "ZZZZ これは棋譜の行ではない\n-3334FU\n");
        fs::write(&path, &body).expect("書き出し");
        let record = read_record(&path, KifuFormat::Csa)
            .unwrap_or_else(|e| panic!("{base_name}: 飛ばせる行で記録を断った: {e}"));
        assert_eq!(
            moves_len(&record),
            4,
            "{base_name}: 飛ばした行の後ろを落とした"
        );

        let path = dir.join(format!("broken-{base_name}.csa"));
        let body = base.replace("-3334FU\n", "-5554FU\n");
        fs::write(&path, &body).expect("書き出し");
        let Err(message) = read_as(&path, KifuFormat::Csa) else {
            panic!("{base_name}: 指せない手のある記録を通した");
        };
        assert!(
            message.to_string().contains("5554"),
            "{base_name}: 読めなかった行を名指ししていない: {message}"
        );
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_csa_that_reached_its_end_gets_no_warning() {
    let dir = temp_dir("csa-not-cut");
    let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n+2726FU\n-8384FU\n%TORYO\n";
    let timed_out = "V2.2\nN+山田\nPI\n+\n+7776FU\n%TIME_UP\n";

    let cases: [(&str, String); 5] = [
        ("2局を連結", format!("{whole}{whole}")),
        ("2局を区切りで分ける", format!("{whole}/\n{whole}")),
        (
            "終局の後ろに解説行",
            format!("{whole}-3122GI が敗着だった\n"),
        ),
        ("終局の後ろに指し手の形の行", format!("{whole}-3122GI\n")),
        (
            "special にしない終局のあとに2局目",
            format!("{timed_out}{whole}"),
        ),
    ];

    for (name, body) in cases {
        let path = dir.join(format!("{name}.csa"));
        fs::write(&path, &body).expect("書き出し");

        let record = read_record(&path, KifuFormat::Csa)
            .unwrap_or_else(|e| panic!("{name}: 読めている CSA を断った: {e}"));
        assert!(moves_len(&record) > 1, "{name}: 指し手が1つも入っていない");
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn why_a_file_is_not_a_kifu_is_said_in_every_format() {
    let dir = temp_dir("not-a-kifu");

    let broken_move = "先手：山田\n後手：田中\n手合割：平手\n\
                       手数----指手---------消費時間--\n   1 ５五歩(56)\n";
    let cases: [(&str, KifuFormat, Vec<u8>, &str); 6] = [
        (
            "csa",
            KifuFormat::Csa,
            b"this is not a csa file\n".to_vec(),
            "CSA として読めません",
        ),
        (
            "jkf",
            KifuFormat::Jkf,
            br#"{"header":"#.to_vec(),
            "JKF（JSON）として壊れています",
        ),
        (
            "kif",
            KifuFormat::Kif,
            b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n".to_vec(),
            "棋譜として読めない行があります",
        ),
        (
            "ki2",
            KifuFormat::Ki2,
            b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n".to_vec(),
            "棋譜として読めない行があります",
        ),
        (
            "kif",
            KifuFormat::Kif,
            EUC_JP.encode(broken_move).0.into_owned(),
            "棋譜として読めない行があります",
        ),
        (
            "kif",
            KifuFormat::Kif,
            UTF_16LE.encode(broken_move).0.into_owned(),
            "棋譜として読めない行があります",
        ),
    ];

    for (i, (ext, kind, body, must_say)) in cases.into_iter().enumerate() {
        let path = dir.join(format!("case{i}.{ext}"));
        fs::write(&path, &body).expect("書き出し");
        let err = read_record(&path, kind)
            .err()
            .unwrap_or_else(|| panic!("case{i}: 読めてしまった"));
        let message = err.to_string();
        assert!(
            message.contains(must_say),
            "case{i}: 「{must_say}」を言っていない: {message}"
        );
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn every_handicap_is_readable() {
    let dir = temp_dir("handicap");

    for name in HANDICAPS {
        let path = dir.join(format!("{name}.kif"));
        fs::write(&path, one_move_kif(name)).expect("書き出し");

        let record = read_record(&path, KifuFormat::Kif)
            .unwrap_or_else(|e| panic!("{name} が読めない: {e}"));
        assert_eq!(moves_len(&record), 2, "{name} の指し手数");
    }

    fs::remove_dir_all(&dir).ok();
}
