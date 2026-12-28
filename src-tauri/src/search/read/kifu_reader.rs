//! 棋譜のファイルを読み取って、oxshogi の `Record` に変換する処理。形式ごとの読み取りの違いを隠蔽する。

use std::fs;
use std::path::Path;

use encoding_rs::SHIFT_JIS;
use oxshogi::{import_jkf, import_ki2, import_kif, ImportedRecord, Jkf, Record, TextEncoding};

use crate::search::read::csa::parse_csa_portable;
use crate::search::read::diagnosis::{cannot_open, parse_failed, unreadable_record, RecordError};
use crate::search::read::encoding::{encoding_of, read_bytes, read_portable};
use crate::search::read::fs_scan::{FileRecord, KifuKind};
use crate::search::read::outcome::{KifuReadError, ReadOutcome};

/// 1つの棋譜のファイルを読み取る。
///
/// 読み取れた棋譜でも、oxshogi が読み飛ばした行がある場合がある。読み飛ばした行は警告にならない。
///
/// # エラー
///
/// ファイルを開けない場合、大きさが上限を超える場合、棋譜として読み取れない場合に、
/// 画面に表示する文を返す。
pub fn read_to_record(rec: &FileRecord) -> Result<ReadOutcome, KifuReadError> {
    read_path_inner(&rec.path, rec.kind)
}

/// 索引に追加する内容がない場合に `true` を返す。
///
/// 指し手、見出し、開始局面のコメントがなく、開始局面が平手または駒がない局面である棋譜が該当する。
/// 特殊な手だけがある棋譜も該当する。
pub(crate) fn says_nothing(record: &Record) -> bool {
    let metadata = record.metadata();
    moves_played(record) == 0
        && metadata.standard_metadata_keys().next().is_none()
        && metadata.custom_metadata_keys().next().is_none()
        && is_hirate_or_empty(record.initial_position())
        && record.first().comment().is_empty()
}

/// 本譜と全部の変化にある指し手の数を返す。特殊な手は数えない。
pub(crate) fn moves_played(record: &Record) -> usize {
    record
        .iter()
        .filter(|node| matches!(node.recorded_move(), oxshogi::MoveOrSpecialMove::Move(_)))
        .count()
}

fn is_hirate_or_empty(position: &oxshogi::Position) -> bool {
    let nothing_on_the_board = oxshogi::Square::ALL
        .iter()
        .all(|square| position.board().at(*square).is_none());
    let nothing_in_hand = [oxshogi::Color::Black, oxshogi::Color::White]
        .into_iter()
        .all(|color| position.hand(color).counts().iter().all(|(_, n)| *n == 0));
    *position == oxshogi::Position::new() || (nothing_on_the_board && nothing_in_hand)
}

/// 読み飛ばした行があり、`says_nothing` が `true` になる結果を、エラーに変換する。
///
/// oxshogi は、棋譜ではない文字列を、全部の行を読み飛ばした空の棋譜として返す場合がある。
/// 読み飛ばした行がない空の棋譜は、エラーにしない。
pub(crate) fn recognised(imported: ImportedRecord) -> Result<Record, RecordError> {
    match imported.skipped_lines.first() {
        Some(first) if says_nothing(&imported.record) => Err(RecordError::NothingRecognised {
            line_number: first.line_number,
            text: first.text.clone(),
        }),
        _ => Ok(imported.record),
    }
}

const SIZE_LIMIT: u64 = 8 * 1024 * 1024;

fn too_large_to_be_a_kifu(len: u64) -> bool {
    len > SIZE_LIMIT
}

#[cfg(test)]
fn read_path_to_record(path: &Path, kind: KifuKind) -> Result<Record, KifuReadError> {
    match read_path_inner(path, kind)? {
        ReadOutcome::Indexable { record, .. } => Ok(*record),
        ReadOutcome::NothingToIndex { warns, .. } => panic!(
            "題材に索引へ入れる局面が無い。`read_path_inner` で受けること（warns: {warns:?}）"
        ),
    }
}

fn is_blank(bytes: &[u8]) -> bool {
    let blank = |s: &str| {
        s.chars()
            .all(|c| c.is_whitespace() || c == '\u{feff}' || c == '\0')
    };
    if blank(&String::from_utf8_lossy(bytes)) {
        return true;
    }
    TextEncoding::CANDIDATES
        .iter()
        .map(|enc| encoding_of(*enc))
        .chain(std::iter::once(SHIFT_JIS))
        .any(|enc| blank(&enc.decode(bytes).0))
}

fn read_jkf(bytes: &[u8]) -> Result<Record, RecordError> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let text = std::str::from_utf8(bytes).map_err(|_| RecordError::JkfNotUtf8)?;
    let jkf: Jkf = serde_json::from_str(text).map_err(RecordError::JkfJson)?;
    if jkf
        .initial
        .as_ref()
        .is_some_and(|initial| initial.preset == "OTHER" && initial.data.is_none())
    {
        return Err(RecordError::JkfNoBoard);
    }
    import_jkf(&jkf).map_err(RecordError::JkfRecord)
}

fn read_path_inner(path: &Path, kind: KifuKind) -> Result<ReadOutcome, KifuReadError> {
    let file = fs::File::open(path).map_err(cannot_open)?;
    if let Ok(meta) = file.metadata() {
        if too_large_to_be_a_kifu(meta.len()) {
            return Err(parse_failed(format!(
                "棋譜として読むには大きすぎます（{} MiB。上限は {} MiB）。\
                 棋譜ではないファイルに棋譜の拡張子が付いていないか確認してください",
                meta.len().div_ceil(1024 * 1024),
                SIZE_LIMIT / (1024 * 1024),
            )));
        }
    }
    let bytes = read_bytes(path)?;
    let record = match kind {
        KifuKind::Kif => read_portable(&bytes, |text| {
            import_kif(text).map_err(RecordError::Kakinoki)
        })?,
        KifuKind::Ki2 => read_portable(&bytes, |text| {
            import_ki2(text).map_err(RecordError::Kakinoki)
        })?,
        KifuKind::Csa => parse_csa_portable(&bytes)?,
        KifuKind::Jkf => read_jkf(&bytes).map_err(|e| parse_failed(unreadable_record(e)))?,
    };

    let warns = Vec::new();

    if says_nothing(&record) {
        let looks_intentional = !is_blank(&bytes);
        return Ok(ReadOutcome::NothingToIndex {
            warns,
            looks_intentional,
        });
    }

    Ok(ReadOutcome::Indexable {
        record: Box::new(record),
        warns,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::message::SCREEN_MESSAGE_LIMIT;
    use crate::search::read::csa::viewer_refuses;
    use crate::search::read::encoding::{can_be_named, describe, Evidence, Unparsable};
    use encoding_rs::{Encoding, EUC_JP, ISO_2022_JP, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8};
    use oxshogi::{detect_declared_encoding, RecordMetadataKey};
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

    fn read_indexable(
        path: &Path,
        kind: KifuKind,
    ) -> Result<(Record, Vec<crate::search::message::ScreenMessage>), KifuReadError> {
        match read_path_inner(path, kind)? {
            ReadOutcome::Indexable { record, warns } => Ok((*record, warns)),
            ReadOutcome::NothingToIndex { warns, .. } => panic!(
                "題材に索引へ入れる局面が無い。`read_path_inner` で受けること（warns: {warns:?}）"
            ),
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

            let record = read_path_to_record(&path, KifuKind::Kif)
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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
        let record =
            read_path_to_record(&path, KifuKind::Csa).expect("消費時間が壊れていても対局は読める");
        assert_eq!(moves_len(&record), 3, "桁あふれの後ろの手を落とした");

        let path = dir.join("存在しない日付.csa");
        fs::write(
            &path,
            "V2.2\n$START_TIME:2004/02/30 10:30:00\nPI\n+\n+7776FU\n%TORYO\n",
        )
        .expect("書き出し");
        let record =
            read_path_to_record(&path, KifuKind::Csa).expect("日付が壊れていても対局は読める");
        assert_eq!(
            record
                .metadata()
                .standard_metadata(RecordMetadataKey::StartDatetime),
            Some("2004/02/30 10:30:00"),
            "書かれた日付を残していない"
        );

        let ok_path = dir.join("ok.csa");
        fs::write(&ok_path, "V2.2\nPI\n+\n+7776FU\n%TORYO\n").expect("書き出し");
        let record = read_path_to_record(&ok_path, KifuKind::Csa).expect("正常な CSA が読めること");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

            let (record, _) = read_indexable(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{name}: 読めない: {e}"));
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

            let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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

        let err = read_path_to_record(&path, KifuKind::Jkf).expect_err("読めないこと");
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

            let record = read_path_to_record(&path, KifuKind::Kif)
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
            let outcome = read_path_inner(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{label} が読めなかった扱いになっている: {e}"));
            let ReadOutcome::NothingToIndex {
                warns,
                looks_intentional,
            } = outcome
            else {
                panic!("{label} を弾いていない");
            };
            assert!(
                warns.is_empty(),
                "{label} が警告つきで弾かれている: {warns:?}"
            );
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
        let record = read_path_to_record(&moveless, KifuKind::Kif).expect("0手の棋譜は読めること");
        assert_eq!(moves_len(&record), 1, "初期局面だけのはず");

        let handicap = dir.join("handicap.kif");
        let (bytes, _, _) = SHIFT_JIS.encode("手合割：香落ち\n");
        fs::write(&handicap, &bytes).expect("書き出し");
        read_path_to_record(&handicap, KifuKind::Kif).expect("手合割だけの棋譜は読めること");

        let note = dir.join("note.kif");
        let (bytes, _, _) = SHIFT_JIS.encode("*この局面から考える\n");
        fs::write(&note, &bytes).expect("書き出し");
        read_path_to_record(&note, KifuKind::Kif).expect("コメントだけの棋譜は読めること");

        let mate = dir.join("mate.kif");
        let (bytes, _, _) = SHIFT_JIS.encode(BOARD_ONLY_KIF);
        fs::write(&mate, &bytes).expect("書き出し");
        let board = read_path_to_record(&mate, KifuKind::Kif).expect("盤面だけの棋譜は読めること");
        assert_ne!(
            *board.initial_position(),
            oxshogi::Position::new(),
            "盤面が読めていない題材になっている"
        );

        let custom = dir.join("custom-header.kif");
        let (bytes, _, _) = SHIFT_JIS.encode("研究テーマ：角換わり\n");
        fs::write(&custom, &bytes).expect("書き出し");
        let record = read_path_to_record(&custom, KifuKind::Kif)
            .expect("決まった語でない見出しを落としている");
        assert!(
            record.metadata().standard_metadata_keys().next().is_none(),
            "決まった語の欄に入る題材になっている"
        );

        let path = dir.join("special-only.jkf");
        fs::write(&path, r#"{"header":{},"moves":[{},{"special":"TORYO"}]}"#).expect("書き出し");
        let Ok(ReadOutcome::NothingToIndex { .. }) = read_path_inner(&path, KifuKind::Jkf) else {
            panic!("特殊な手だけの記録を索引に入れている");
        };

        let path = dir.join("move-only-in-a-fork.kif");
        let (bytes, _, _) = SHIFT_JIS
            .encode("手数----指手---------消費時間--\n   1 投了\n\n変化：1手\n   1 ７六歩(77)\n");
        fs::write(&path, &bytes).expect("書き出し");
        read_path_to_record(&path, KifuKind::Kif).expect("変化の中の手を落としている");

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
        use crate::workspace::record::export_for_extension;

        let dir = temp_dir("just-created");

        let blank: oxshogi::Jkf =
            serde_json::from_str(r#"{"header":{},"initial":{"preset":"HIRATE"},"moves":[{}]}"#)
                .expect("新規作成の既定の JKF");

        for (ext, kind) in [
            ("kif", KifuKind::Kif),
            ("ki2", KifuKind::Ki2),
            ("csa", KifuKind::Csa),
            ("jkf", KifuKind::Jkf),
        ] {
            let path = dir.join(format!("新規.{ext}"));
            let content = export_for_extension(&blank, &path)
                .unwrap_or_else(|e| panic!("{ext}: 新規作成の既定を本文にできない: {e:?}"));
            assert!(!content.is_empty(), "{ext}: 0バイトのファイルを作っている");
            fs::write(&path, &content).expect("書き出し");

            match read_path_inner(&path, kind) {
                Ok(
                    ReadOutcome::Indexable { warns, .. }
                    | ReadOutcome::NothingToIndex { warns, .. },
                ) => {
                    assert!(
                        warns.is_empty(),
                        "{ext}: 直しようの無い警告が出た: {warns:?}"
                    );
                }
                Err(e) => panic!("{ext}: 作ったばかりの棋譜を壊れていると言っている: {e}"),
            }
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

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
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
            ("kif", KifuKind::Kif),
            ("ki2", KifuKind::Ki2),
            ("csa", KifuKind::Csa),
            ("jkf", KifuKind::Jkf),
        ];

        for (label, kind) in kinds {
            let missing = dir.join(format!("missing.{label}"));
            let err = read_path_to_record(&missing, kind)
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

                let err = read_path_to_record(&denied, kind)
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

        let message = read_path_to_record(&path, KifuKind::Jkf)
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

        let Err(err) = read_path_to_record(&path, KifuKind::Kif) else {
            panic!("上限を超えたファイルを読んでしまった");
        };
        assert!(
            err.to_string().contains("大きすぎます"),
            "理由が大きさでない: {err}"
        );

        assert!(!too_large_to_be_a_kifu(SIZE_LIMIT), "上限ちょうどを断った");
        assert!(
            too_large_to_be_a_kifu(SIZE_LIMIT + 1),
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

        let record =
            read_path_to_record(&path, KifuKind::Csa).expect("Shift_JIS の CSA が読めること");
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

            let record = read_path_to_record(&path, KifuKind::Csa)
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

            let (record, _) = read_indexable(&path, KifuKind::Csa)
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

    fn viewer_line_patterns() -> Vec<regex::Regex> {
        #[derive(serde::Deserialize)]
        struct Fixture {
            patterns: Vec<String>,
        }

        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/tsshogi_csa_patterns.json");
        let raw = fs::read_to_string(&path).unwrap_or_else(|e| {
            panic!("行パターンの fixture を読めない（{}）: {e}", path.display())
        });
        let fixture: Fixture = serde_json::from_str(&raw)
            .unwrap_or_else(|e| panic!("行パターンの fixture が読めない形になっている: {e}"));

        assert!(
            fixture.patterns.len() > 8,
            "fixture のパターンが {} 個しかない。作り直すこと",
            fixture.patterns.len()
        );

        fixture
            .patterns
            .iter()
            .map(|body| {
                regex::Regex::new(body).unwrap_or_else(|e| {
                    panic!("fixture のパターンを Rust の regex にできない: /{body}/: {e}")
                })
            })
            .collect()
    }

    #[test]
    fn the_viewer_check_agrees_with_the_viewers_patterns() {
        let patterns = viewer_line_patterns();
        let accepted = |line: &str| patterns.iter().any(|re| re.is_match(line));

        let rank = "P1 *  *  *  *  * -OU *  *  * ";
        let bases = [
            "PI",
            "PI82HI22KA",
            "+",
            "-",
            rank,
            "P1 * * * * * -OU * * *",
            "P1 *  *  *  *  *  *  *",
            "P1-KY-KE-GI-KI-OU-KI-GI-KE-KY",
        ];
        type Wobble = (&'static str, fn(&str) -> String);
        let wobbles: [Wobble; 5] = [
            ("そのまま", |s: &str| s.to_owned()),
            ("末尾に空白", |s: &str| format!("{s} ")),
            ("末尾に空白2つ", |s: &str| format!("{s}  ")),
            ("末尾にタブ", |s: &str| format!("{s}\t")),
            ("末尾の空白を削る", |s: &str| {
                s.trim_end_matches(' ').to_owned()
            }),
        ];

        for base in bases {
            for (wobble, apply) in wobbles {
                let line = apply(base);
                let file = format!("{line}\n'");
                assert_eq!(
                    viewer_refuses(file.as_bytes()).is_some(),
                    !accepted(&line),
                    "画面と判定が食い違う（{wobble}）: {line:?}"
                );
            }
        }
    }

    #[test]
    fn an_unreadable_file_is_told_what_it_costs() {
        let dir = temp_dir("csa-cost");

        for (name, capped_case, kind, ext, body, guidance) in [
            (
                "短い理由",
                false,
                KifuKind::Csa,
                "csa",
                "V2.2\nPI\n+ \n+7776FU\n%TORYO\n".to_owned(),
                "V2.2 のヘッダと手番行",
            ),
            (
                "上限を超える理由",
                true,
                KifuKind::Kif,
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
                KifuKind::Jkf,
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

            let Err(KifuReadError::ParseFailed(message)) = read_path_inner(&path, kind) else {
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
    fn the_viewer_check_skips_what_the_viewer_drops() {
        for (name, text) in [
            ("手の無い棋譜が手番行の空白で終わる", "V2.2\nPI\n+ "),
            ("同じく改行で終わる", "V2.2\nPI\n+ \r\n"),
            ("BOM の後ろ", "\u{feff}V2.2\nPI\n+ \n"),
            ("2局目の手番行", "V2.2\nPI\n+\n/\nV2.2\nPI\n+ \n"),
            ("CRLF の2局目", "V2.2\r\nPI\r\n+\r\n/\r\nPI \r\n"),
            (
                "`/` で区切らずに続けた2局目の見出し",
                "V2.2\nPI\n+\n+7776FU\n%TORYO\nV2.2\nPI \n+ \n+2726FU\n%TORYO\n",
            ),
            ("`$` の行の値の中のカンマ", "$EVENT:A,PI \nPI\n+\n+7776FU\n"),
            ("名前の行の値の中のカンマ", "N+a,+ \nPI\n+\n+7776FU\n"),
        ] {
            assert!(
                viewer_refuses(text.as_bytes()).is_none(),
                "{name}: 画面が読まない所で断った: {text:?}"
            );
        }

        for (name, text) in [
            ("1局目の手番行", "V2.2\nPI\n+ \n+7776FU\n/\nV2.2\nPI\n+\n"),
            (
                "`/` で始まるだけの行は区切りでない",
                "V2.2\n/x\nPI\n+ \n+7776FU\n",
            ),
            ("段の空きの直後に駒", "P2 *-HI *  *  *  *  * -KA * "),
            (
                "手番の前の文はカンマの後ろでも見る",
                "V2.2\nPI,+ \n+7776FU\n",
            ),
        ] {
            assert!(
                viewer_refuses(text.as_bytes()).is_some(),
                "{name}: 画面が断る形を通した: {text:?}"
            );
        }
    }

    #[test]
    fn what_the_viewer_refuses_the_index_refuses() {
        let dir = temp_dir("csa-viewer-bound");
        let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

        let board_csa = format!("V2.2\n{BOARD_ONLY_CSA}\n+\n+5958OU\n%TORYO\n");
        let first_rank = BOARD_ONLY_CSA.split('\n').next().expect("1段目");

        for (name, body) in [
            ("手番行の末尾に空白", whole.replace("\n+\n", "\n+ \n")),
            ("PI の末尾に空白", whole.replace("PI\n", "PI \n")),
            (
                "段の末尾に空白が1つ余る",
                board_csa.replace(first_rank, &format!("{first_rank} ")),
            ),
            (
                "段が7升で切れている",
                board_csa.replace(first_rank, "P1 *  *  *  *  *  *  *"),
            ),
            (
                "空きの升の直後に空白なしで駒",
                board_csa.replace(
                    "P2 *  *  *  *  *  *  *  *  * ",
                    "P2 *-HI *  *  *  *  * -KA * ",
                ),
            ),
        ] {
            let path = dir.join(format!("{name}.csa").replace('/', "_"));
            fs::write(&path, &body).expect("書き出し");

            let read = read_path_inner(&path, KifuKind::Csa);
            assert!(
                matches!(read, Err(KifuReadError::ParseFailed(_))),
                "{name}: 画面で開けない形を索引に入れた"
            );
        }

        let mut board_trimmed = String::new();
        for line in BOARD_ONLY_CSA.split('\n') {
            board_trimmed.push_str(line.trim_end());
            board_trimmed.push('\n');
        }
        for (name, body) in [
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

            let (record, warns) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{name}: 画面で開ける形を索引が断った: {e}"));
            assert!(
                moves_len(&record) >= 2,
                "{name}: 手が読めていない: {}",
                moves_len(&record)
            );
            assert!(warns.is_empty(), "{name}: 直しようの無い警告: {warns:?}");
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

                let (record, warns) = read_indexable(&path, KifuKind::Csa)
                    .unwrap_or_else(|e| panic!("{name}: 画面が読む綴りを断った: {e}"));
                assert_eq!(moves_len(&record), 4, "{name}: 全部読めていない");
                assert!(warns.is_empty(), "{name}: 直しようの無い警告: {warns:?}");
            }

            let path = dir.join(format!("skipped-{base_name}.csa"));
            let body = base.replace("-3334FU\n", "ZZZZ これは棋譜の行ではない\n-3334FU\n");
            fs::write(&path, &body).expect("書き出し");
            let (record, _) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{base_name}: 飛ばせる行で記録を断った: {e}"));
            assert_eq!(
                moves_len(&record),
                4,
                "{base_name}: 飛ばした行の後ろを落とした"
            );

            let path = dir.join(format!("broken-{base_name}.csa"));
            let body = base.replace("-3334FU\n", "-5554FU\n");
            fs::write(&path, &body).expect("書き出し");
            let Err(KifuReadError::ParseFailed(message)) = read_path_inner(&path, KifuKind::Csa)
            else {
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

            let (record, warns) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{name}: 読めている CSA を断った: {e}"));
            assert!(moves_len(&record) > 1, "{name}: 指し手が1つも入っていない");
            assert!(warns.is_empty(), "{name}: 余計な警告が出た: {warns:?}");
        }

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn why_a_file_is_not_a_kifu_is_said_in_every_format() {
        let dir = temp_dir("not-a-kifu");

        let broken_move = "先手：山田\n後手：田中\n手合割：平手\n\
                           手数----指手---------消費時間--\n   1 ５五歩(56)\n";
        let cases: [(&str, KifuKind, Vec<u8>, &str); 6] = [
            (
                "csa",
                KifuKind::Csa,
                b"this is not a csa file\n".to_vec(),
                "CSA として読めません",
            ),
            (
                "jkf",
                KifuKind::Jkf,
                br#"{"header":"#.to_vec(),
                "JKF（JSON）として壊れています",
            ),
            (
                "kif",
                KifuKind::Kif,
                b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n".to_vec(),
                "棋譜として読めない行があります",
            ),
            (
                "ki2",
                KifuKind::Ki2,
                b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n".to_vec(),
                "棋譜として読めない行があります",
            ),
            (
                "kif",
                KifuKind::Kif,
                EUC_JP.encode(broken_move).0.into_owned(),
                "棋譜として読めない行があります",
            ),
            (
                "kif",
                KifuKind::Kif,
                UTF_16LE.encode(broken_move).0.into_owned(),
                "棋譜として読めない行があります",
            ),
        ];

        for (i, (ext, kind, body, must_say)) in cases.into_iter().enumerate() {
            let path = dir.join(format!("case{i}.{ext}"));
            fs::write(&path, &body).expect("書き出し");
            let err = read_path_to_record(&path, kind)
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

            let record = read_path_to_record(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{name} が読めない: {e}"));
            assert_eq!(moves_len(&record), 2, "{name} の指し手数");
        }

        fs::remove_dir_all(&dir).ok();
    }
}
