//! 棋譜のファイルの読み取りと、新しい棋譜の書き込み。文字コードの判定と、拡張子と形式の対応を隠蔽する。

use std::fs;
use std::io::Write;
use std::path::Path;

use oxshogi::Jkf;

use crate::kifu::export::{export_kifu, normalized, KifuFormat};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::ensure_not_exists;

/// `path` に新しいファイルを作成して、`content` を書き込む。存在するファイルは変更しない。
///
/// # エラー
///
/// 同じ名前の項目がある場合は `AlreadyExists` を返す。`existing_path` は `path` になる。
/// リンク先がないシンボリックリンクの場合と、検査の直後に他の処理が作成した場合は、
/// `existing_path` が `None` になる。書き込みに失敗した場合は、途中まで書き込んだファイルが残る。
pub fn write_new_file(path: &Path, content: &str) -> Result<(), FsError> {
    ensure_not_exists(path)?;

    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(FsError::from)?;

    file.write_all(content.as_bytes()).map_err(FsError::from)
}

/// 棋譜のファイルの文字コードを判定して、UTF-8 の文字列で返す。先頭の BOM は除去する。
///
/// 判定には、索引を作成する処理と同じ `oxshogi::decode_record_bytes` を使用する。
///
/// # エラー
///
/// どの文字コードでもデコードできない場合は、置換文字を含む文字列を返さないで、`KifuParseFailed` を返す。
pub fn read_text_portable(path: &Path) -> Result<String, FsError> {
    let bytes = fs::read(path).map_err(FsError::from)?;

    match oxshogi::decode_record_bytes(&bytes) {
        Some(decoded) => Ok(decoded.text),
        None => Err(FsError::new(
            FsErrorCode::KifuParseFailed,
            "no candidate encoding decodes this file without errors",
        )
        .with_path(path.to_string_lossy().to_string())),
    }
}

/// `jkf_data` を正規化した値に置き換えてから、`file_path` の拡張子の形式の文字列に変換する。
/// ファイルに書き込まない。
///
/// # エラー
///
/// 正規化または変換に失敗した場合は `KifuConversionFailed`、
/// 対応していない拡張子の場合は `InvalidExtension` を返す。
pub fn export_new_kifu(jkf_data: &mut Jkf, file_path: &Path) -> Result<String, FsError> {
    *jkf_data = normalized(jkf_data).map_err(|e| {
        FsError::new(
            FsErrorCode::KifuConversionFailed,
            format!("normalize failed: {e}"),
        )
    })?;
    export_for_extension(jkf_data, file_path)
}

/// `jkf_data` を、`file_path` の拡張子の形式の文字列に変換する。正規化しない。ファイルに書き込まない。
///
/// 指し手がない棋譜の場合も、開始局面を記載するので、空の文字列にならない。
///
/// # エラー
///
/// 変換に失敗した場合は `KifuConversionFailed` を返して、`message` に oxshogi のエラーの文を設定する。
/// 対応していない拡張子の場合は `InvalidExtension` を返す。
pub fn export_for_extension(jkf_data: &Jkf, file_path: &Path) -> Result<String, FsError> {
    let Some(format) = KifuFormat::of_path(file_path) else {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "unsupported kifu format")
                .with_path(file_path.to_string_lossy().to_string()),
        );
    };
    export_kifu(jkf_data, format)
        .map_err(|e| FsError::new(FsErrorCode::KifuConversionFailed, e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxshogi::{
        export_jkf, import_csa, import_jkf_string, import_ki2, import_kif, JkfHeader, JkfInitial,
        JkfMoveWithForksAndInfo,
    };
    use test_support::kifu::one_move_kif;

    type Reparse = fn(&str) -> Result<Jkf, String>;

    fn parse_kif_str(text: &str) -> Result<Jkf, String> {
        import_kif(text)
            .map(|read| export_jkf(&read.record))
            .map_err(|e| e.to_string())
    }

    fn parse_ki2_str(text: &str) -> Result<Jkf, String> {
        import_ki2(text)
            .map(|read| export_jkf(&read.record))
            .map_err(|e| e.to_string())
    }

    fn parse_csa_str(text: &str) -> Result<Jkf, String> {
        import_csa(text)
            .map(|read| export_jkf(&read.record))
            .map_err(|e| e.to_string())
    }

    fn parse_jkf_str(text: &str) -> Result<Jkf, String> {
        import_jkf_string(text)
            .map(|record| export_jkf(&record))
            .map_err(|e| e.to_string())
    }

    fn blank_with(initial: JkfInitial) -> Jkf {
        Jkf {
            header: JkfHeader::new(),
            initial: Some(initial),
            moves: vec![JkfMoveWithForksAndInfo::default()],
        }
    }

    #[test]
    fn opening_a_kifu_never_returns_mojibake() {
        use encoding_rs::{EUC_JP, UTF_8};

        let dir = std::env::temp_dir().join(format!("obs-shogi-read-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("作業場所");

        let kifu = "V2.2\nN+山田太郎\nPI\n+\n+7776FU\n%TORYO\n";

        for enc in [UTF_8, EUC_JP] {
            let path = dir.join(format!("{}.csa", enc.name()));
            fs::write(&path, enc.encode(kifu).0.as_ref()).expect("書き出し");

            let text = read_text_portable(&path)
                .unwrap_or_else(|e| panic!("{}: 読めない: {}", enc.name(), e.message));
            assert_eq!(text, kifu, "{} の棋譜が化けた", enc.name());
        }

        let broken = dir.join("broken.csa");
        fs::write(&broken, [0x81u8, 0xFF, 0xFE, 0x81, 0xFF]).expect("書き出し");
        let err = read_text_portable(&broken).expect_err("化けた文字列を返した");
        assert!(
            matches!(err.code, FsErrorCode::KifuParseFailed),
            "読めなかった理由が違う: {:?}",
            err.code
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn the_extension_decides_which_format_is_written() {
        let source = parse_kif_str(&one_move_kif("平手")).expect("題材の KIF が読めること");

        for (format, reparse) in [
            ("kif", parse_kif_str as Reparse),
            ("ki2", parse_ki2_str as Reparse),
            ("csa", parse_csa_str as Reparse),
            ("jkf", parse_jkf_str as Reparse),
        ] {
            let written = export_for_extension(&source, Path::new(&format!("a.{format}")))
                .unwrap_or_else(|e| panic!("{format} を書けない: {}", e.message));

            let back = reparse(&written)
                .unwrap_or_else(|e| panic!("{format} として読み戻せない: {e}\n{written}"));
            assert_eq!(back.moves.len(), source.moves.len(), "{format} の指し手");
        }

        let err = export_for_extension(&source, Path::new("a.xxx"))
            .expect_err("知らない拡張子は失敗すること");
        assert!(
            matches!(err.code, FsErrorCode::InvalidExtension),
            "{:?}",
            err.code
        );
    }

    #[test]
    fn no_format_exports_a_blank_record_as_nothing() {
        let blank = blank_with(JkfInitial {
            preset: "HIRATE".to_owned(),
            data: None,
        });

        for ext in ["kif", "ki2", "csa", "jkf"] {
            let text = export_for_extension(&blank, Path::new(&format!("新規.{ext}")))
                .unwrap_or_else(|e| panic!("{ext} を書けない: {}", e.message));
            assert!(!text.is_empty(), "{ext} が空になっている");
        }

        let ki2 = export_for_extension(&blank, Path::new("新規.ki2")).expect("書けること");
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

        for (format, reparse) in [
            ("kif", parse_kif_str as Reparse),
            ("ki2", parse_ki2_str as Reparse),
            ("csa", parse_csa_str as Reparse),
            ("jkf", parse_jkf_str as Reparse),
        ] {
            let written = export_for_extension(&source, Path::new(&format!("組んだ局面.{format}")))
                .unwrap_or_else(|e| panic!("{format} を書けない: {}", e.message));

            let back = reparse(&written)
                .unwrap_or_else(|e| panic!("{format} として読み戻せない: {e}\n{written}"));

            let data = back
                .initial
                .as_ref()
                .unwrap_or_else(|| panic!("{format} が開始局面を落とした:\n{written}"))
                .data
                .as_ref()
                .unwrap_or_else(|| panic!("{format} が盤面を落とした:\n{written}"));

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
            assert_eq!(data.board, composed.board, "{format} の盤:\n{written}");
            assert_eq!(
                held(&data.hands),
                held(&composed.hands),
                "{format} の持ち駒:\n{written}"
            );
            assert_eq!(data.color, composed.color, "{format} の手番:\n{written}");
        }
    }

    #[test]
    fn what_could_not_be_written_is_named_in_the_message() {
        let mut jkf = parse_kif_str(&one_move_kif("平手")).expect("題材の KIF が読めること");
        jkf.moves[1]
            .recorded_move
            .as_mut()
            .expect("指し手が無い")
            .from = Some(oxshogi::JkfPlaceFormat { x: 5, y: 5 });

        let err = export_for_extension(&jkf, Path::new("a.kif")).expect_err("読めない手を書いた");
        assert!(
            matches!(err.code, FsErrorCode::KifuConversionFailed),
            "{:?}",
            err.code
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
            let err = export_for_extension(&jkf, Path::new(&format!("a.{ext}")))
                .expect_err("盤の無い OTHER を書いた");
            assert!(
                matches!(err.code, FsErrorCode::KifuConversionFailed),
                "{ext}: {:?}",
                err.code
            );
        }
    }

    #[test]
    fn a_new_file_gets_the_content_and_an_existing_one_is_left_alone() {
        let dir = test_support::dir::temp_dir("write-new");
        let path = dir.join("a.kif");

        write_new_file(&path, "本文").expect("書けること");
        assert_eq!(fs::read_to_string(&path).expect("読めること"), "本文");

        let err = write_new_file(&path, "上書き").expect_err("在るファイルに書いた");
        assert!(
            matches!(err.code, FsErrorCode::AlreadyExists),
            "{:?}",
            err.code
        );
        assert_eq!(err.existing_path, Some(path.to_string_lossy().to_string()));
        assert_eq!(fs::read_to_string(&path).expect("読めること"), "本文");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_second_bom_is_not_left_at_the_head() {
        let dir = test_support::dir::temp_dir("double-bom");
        let path = dir.join("a.csa");
        let kifu = "V2.2\nPI\n+\n+7776FU\n";
        let mut bytes = b"\xEF\xBB\xBF\xEF\xBB\xBF".to_vec();
        bytes.extend_from_slice(kifu.as_bytes());
        fs::write(&path, bytes).expect("書けない");

        assert_eq!(read_text_portable(&path).expect("読めること"), kifu);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_unreadable_kifu_is_named_in_the_error() {
        let dir = test_support::dir::temp_dir("unreadable");
        let path = dir.join("broken.csa");
        fs::write(&path, [0x81u8, 0xFF, 0xFE, 0x81, 0xFF]).expect("書けない");

        let err = read_text_portable(&path).expect_err("化けた文字列を返した");
        assert_eq!(err.path, Some(path.to_string_lossy().to_string()));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn new_kifu_fixture_matches_what_create_writes() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/new_kifu_files.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let cases = fixture["cases"].as_array().expect("cases が配列でない");
        assert!(!cases.is_empty(), "cases が空");

        for case in cases {
            let label = case["label"].as_str().expect("label が無い");
            let jkf: Jkf = serde_json::from_value(case["jkf"].clone()).expect("jkf が読めない");
            let files = case["files"].as_object().expect("files が無い");
            assert_eq!(files.len(), 3, "{label}: kif・ki2・csa の3つを並べる");

            for (ext, expected) in files {
                let mut created = jkf.clone();
                let content = export_new_kifu(&mut created, Path::new(&format!("新規.{ext}")))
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

            let mut created = jkf.clone();
            let content = export_new_kifu(&mut created, Path::new("新規.jkf"))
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
            serde_json::from_str(&fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let jkf: Jkf = serde_json::from_value(fixture["jkf"].clone()).expect("jkf が読めない");
        let expected: Vec<&str> = fixture["csa"]
            .as_array()
            .expect("csa が配列でない")
            .iter()
            .map(|line| line.as_str().expect("行が文字列でない"))
            .collect();

        let content = export_for_extension(&jkf, Path::new("a.csa")).expect("CSA を書けない");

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
            serde_json::from_str(&fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let jkf: Jkf = serde_json::from_value(fixture["jkf"].clone()).expect("jkf が読めない");
        let files = fixture["files"].as_object().expect("files が無い");
        assert_eq!(files.len(), 2, "kif・ki2 の2つを並べる");

        for (ext, expected) in files {
            let content = export_for_extension(&jkf, Path::new(&format!("a.{ext}")))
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

        let content = export_for_extension(&jkf, Path::new("a.jkf")).expect("jkf を書き出せない");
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
}
