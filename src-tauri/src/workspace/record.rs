//! ワークスペースの中の棋譜ファイルを読み、拡張子が指す形式で綴る。

use std::fs;
use std::io::Write;
use std::path::Path;

use oxshogi::Jkf;

use crate::kifu::spell::{normalized, spell, KifuFormat};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::ensure_not_exists;
use kifu_text::decode_kifu;

/// `path` に新しいファイルを作り、`content` を書く。
///
/// 名前が在る項目に当たれば、書かずに `AlreadyExists` を返し、`existing_path` に `path` を載せる。
/// 名前の衝突を出す画面は、その欄で衝突した相手を名指しする。行き先の無い symlink と、
/// 検査した後に別の手で作られた場合は、`create_new` が断るので `existing_path` が空になる。
pub fn write_new_file(path: &Path, content: &str) -> Result<(), FsError> {
    ensure_not_exists(path)?;

    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(FsError::from)?;

    file.write_all(content.as_bytes()).map_err(FsError::from)
}

/// 画面に開く棋譜を読み、復号した文字列を返す。
///
/// 文字コードの判断は [`kifu_text::decode_kifu`] が持つ。ここで別に決めると、
/// 索引（`search::read::kifu_reader`）と**同じファイルについて違う文字列を見る**。
///
/// # 化けた文字列を返さない
///
/// 誤りを無視して復号すると、返るのは化けた文字列でも `Ok`。それを webview へ渡すと
/// `tsshogi` のインポータは `Error` ではなく0手の棋譜を返す
/// （`entities/kifu/api/parse.ts` の doc が明記している）ので、
/// 利用者には「開いたのに中身が無い」としか見えず、原因に辿り着けない。
/// 読めないなら読めないと言う。
pub fn read_text_portable(path: &Path) -> Result<String, FsError> {
    let bytes = fs::read(path).map_err(FsError::from)?;

    // BOM はバイト列からは落とさない。`declared_encoding` は BOM を見て UTF-16 を名乗る
    match decode_kifu(&bytes) {
        Some(decoded) => Ok(strip_utf8_bom_str(&decoded.text).to_owned()),
        None => Err(FsError::new(
            FsErrorCode::KifuParseFailed,
            "no candidate encoding decodes this file without errors",
        )
        .with_path(path.to_string_lossy().to_string())),
    }
}

/// 復号後の文字列の先頭に残る BOM（`U+FEFF`）を1つ落とす。
///
/// `Encoding::decode` は、UTF-8 でも UTF-16 でも先頭の BOM を1つ消費する。
/// 文字として残るのは、BOM が2つ続くファイルの2つ目。
/// 残したまま `tsshogi` に渡すと1行目がどの行パターンにも当たらない
fn strip_utf8_bom_str(text: &str) -> &str {
    text.strip_prefix('\u{feff}').unwrap_or(text)
}

/// 新規作成の JKF を正規化してから、`file_path` の拡張子が指す形式の本文にする。
///
/// 正規化した結果は `jkf_data` に残る。
pub fn spell_new_kifu(jkf_data: &mut Jkf, file_path: &Path) -> Result<String, FsError> {
    *jkf_data = normalized(jkf_data).map_err(|e| {
        FsError::new(
            FsErrorCode::KifuConversionFailed,
            format!("normalize failed: {e}"),
        )
    })?;
    spell_for_extension(jkf_data, file_path)
}

/// JKF を、`file_path` の拡張子が指す形式の文字列に綴る。正規化しない。
///
/// 形式名を文字列で受け、正規化してから綴るのは
/// `kifu::convert` の `convert_jkf_to_string_internal`。
///
/// **0バイトにはならない。** 綴りは4形式とも開始局面を名乗る
/// （KIF / KI2 は `手合割`、CSA は `PI`、JKF は JSON の構造）ので、
/// ヘッダも指し手も無い JKF でも骨組みが残る。
/// 空を書かせない検査は要らない — 空が作れない。
/// 固定するのは `no_format_spells_a_blank_record_as_nothing`。
pub fn spell_for_extension(jkf_data: &Jkf, file_path: &Path) -> Result<String, FsError> {
    let Some(format) = KifuFormat::of_path(file_path) else {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "unsupported kifu format")
                .with_path(file_path.to_string_lossy().to_string()),
        );
    };
    // 綴れなかった理由（知らない手合割、駒の無い升から動かす手）は文言に残す。
    // 固定の文言に潰すと、利用者に出るのは「変換に失敗」だけになる
    spell(jkf_data, format)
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

    /// 開始局面だけの棋譜
    fn blank_with(initial: JkfInitial) -> Jkf {
        Jkf {
            header: JkfHeader::new(),
            initial: Some(initial),
            moves: vec![JkfMoveWithForksAndInfo::default()],
        }
    }

    /// 画面に開く経路が、化けた文字列を返さない。
    ///
    /// 誤りを無視して復号すると、返るのは化けた文字列でも `Ok`。webview へ渡すと
    /// `tsshogi` は `Error` ではなく0手の棋譜を返すので、利用者には
    /// 「開いたのに中身が無い」としか見えない。索引には入っているので、
    /// **検索から辿った先が行き止まりになる**。
    ///
    /// EUC-JP を題材にするのは、`山田太郎` が Shift_JIS としても誤り無く
    /// 復号できるから（半角カナの羅列になる）。UTF-8 → Shift_JIS の順で
    /// 決め打つと、ここが黙って `ｻｳﾅﾄﾂﾀﾏｺ` になる。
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

        // どの候補でも誤りが出るバイト列は、読めたことにしない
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

    /// 拡張子が指す形式で書く。
    ///
    /// `create_kifu_file` / `import_kifu_file` は webview から直に呼べる Tauri コマンドで、
    /// ここが唯一の「どの形式で綴るか」の判断。**取り違えると `a.kif` に
    /// CSA が入る** — 索引は KIF として読んで失敗し、画面でも開けない。
    /// 型検査は落ちない（どの綴り手も `Result<String, ConvertError>` を返す）。
    #[test]
    fn the_extension_decides_which_format_is_written() {
        let source = parse_kif_str(&one_move_kif("平手")).expect("題材の KIF が読めること");

        for (format, reparse) in [
            ("kif", parse_kif_str as Reparse),
            ("ki2", parse_ki2_str as Reparse),
            ("csa", parse_csa_str as Reparse),
            ("jkf", parse_jkf_str as Reparse),
        ] {
            let written = spell_for_extension(&source, Path::new(&format!("a.{format}")))
                .unwrap_or_else(|e| panic!("{format} に綴れない: {}", e.message));

            // 他の形式のパーサでも読めてしまう綴りがあるので、
            // 「その形式で読める」だけでは取り違えを捕まえられない。
            // 書いたものが元の指し手を保つことまで見る
            let back = reparse(&written)
                .unwrap_or_else(|e| panic!("{format} として読み戻せない: {e}\n{written}"));
            assert_eq!(back.moves.len(), source.moves.len(), "{format} の指し手");
        }

        let err = spell_for_extension(&source, Path::new("a.xxx"))
            .expect_err("知らない拡張子は失敗すること");
        assert!(
            matches!(err.code, FsErrorCode::InvalidExtension),
            "{:?}",
            err.code
        );
    }

    /// 0バイトのファイルを作らない。
    ///
    /// 新規作成フォームはファイル名以外すべて任意なので、何も入れずに作ると
    /// 「平手・ヘッダ空・0手」の JKF が来る。既定の操作でここに当たる。
    ///
    /// 0バイトで書いてしまうと `Ok` が返って作成は成功に見えるのに、次に開くと
    /// 「空の棋譜です。」で行き止まりになる。そのダイアログは再読み込みも出さないので、
    /// **アプリの中で中身を入れる手段が無い**（削除して作り直すしかない）。
    /// 索引側は中身の無い記録を黙って通すので、警告もどこにも出ない。
    ///
    /// どの形式も開始局面を名乗るので、4形式とも骨組みを書く。
    /// KI2 が `手合割：平手` を書くのはそのため。
    #[test]
    fn no_format_spells_a_blank_record_as_nothing() {
        let blank = blank_with(JkfInitial {
            preset: "HIRATE".to_owned(),
            data: None,
        });

        for ext in ["kif", "ki2", "csa", "jkf"] {
            let text = spell_for_extension(&blank, Path::new(&format!("新規.{ext}")))
                .unwrap_or_else(|e| panic!("{ext} を綴れない: {}", e.message));
            assert!(!text.is_empty(), "{ext} が空になっている");
        }

        // KI2 が名乗るのは手合割。4形式のうち書くものがいちばん少ないので、
        // ここが空でなければ他の3つも空にならない
        let ki2 = spell_for_extension(&blank, Path::new("新規.ki2")).expect("綴れること");
        assert!(
            ki2.contains("手合割"),
            "KI2 が開始局面を名乗っていない: {ki2:?}"
        );
    }

    /// 組んだ局面が、4形式のどれでも欠けずに往復する。
    ///
    /// 盤に駒を並べて作る経路の出口は `PresetOther` + 盤面データで、
    /// 手合割13のどれにも当たらない。ここが落ちると、作成は成功したように見えて
    /// 次に開いた盤が別の局面になる。しかも壊れるのは**組んだ人の手元だけ**で、
    /// 平手から作った棋譜は無事なので気づくのが遅れる。
    ///
    /// 題材は3手詰（駒が3枚、持ち駒あり、手番は後手）。手合割のどれとも一致せず、
    /// 盤・持ち駒・手番の3つを同時に見られる最小の形。
    ///
    /// 見るのは往復の一致だけで、綴りの中身は見ない。形式ごとの書き方は
    /// oxshogi の担当で、ここが持つのは「渡したものが返ること」。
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
        // `board[x-1][y-1]`。5一に後手玉、5三に先手金、5九に先手玉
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
            let written = spell_for_extension(&source, Path::new(&format!("組んだ局面.{format}")))
                .unwrap_or_else(|e| panic!("{format} に綴れない: {}", e.message));

            let back = reparse(&written)
                .unwrap_or_else(|e| panic!("{format} として読み戻せない: {e}\n{written}"));

            let data = back
                .initial
                .as_ref()
                .unwrap_or_else(|| panic!("{format} が開始局面を落とした:\n{written}"))
                .data
                .as_ref()
                .unwrap_or_else(|| panic!("{format} が盤面を落とした:\n{written}"));

            // 書き手によって、0枚の持ち駒を書くか省くかが違う。枚数で比べる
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

    /// 綴れなかったときに、oxshogi が名指ししたものを消さない。
    ///
    /// `InvalidJkfError` は読めない手・知らない手合割を名指しする。固定の文言に潰すと、
    /// 利用者に出るのは「変換に失敗」だけになり、**どの棋譜のどこが悪いのかを知る手段が無くなる**。
    #[test]
    fn what_could_not_be_written_is_named_in_the_message() {
        let mut jkf = parse_kif_str(&one_move_kif("平手")).expect("題材の KIF が読めること");
        // 駒の無い升から動かす手は、木を組めないので綴れない
        jkf.moves[1]
            .recorded_move
            .as_mut()
            .expect("指し手が無い")
            .from = Some(oxshogi::JkfPlaceFormat { x: 5, y: 5 });

        let err = spell_for_extension(&jkf, Path::new("a.kif")).expect_err("読めない手を綴った");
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

    /// 盤の無い `OTHER` は綴らない。oxshogi は駒の無い盤で読むので、書くと開き直した局面が変わる。
    /// JKF は受けたまま書くので、JKF だけは書ける
    #[test]
    fn an_other_preset_without_a_board_is_not_written() {
        let jkf = blank_with(JkfInitial {
            preset: "OTHER".to_owned(),
            data: None,
        });

        for ext in ["kif", "ki2", "csa"] {
            let err = spell_for_extension(&jkf, Path::new(&format!("a.{ext}")))
                .expect_err("盤の無い OTHER を綴った");
            assert!(
                matches!(err.code, FsErrorCode::KifuConversionFailed),
                "{ext}: {:?}",
                err.code
            );
        }
    }

    /// 新しいファイルへ本文を書き、在る名前には書かない。
    ///
    /// 断るときは衝突した相手を `existing_path` に載せる。名前の衝突を出す画面は
    /// この欄で相手を名指しするので、`create_new` の `AlreadyExists` だけに任せると相手が消える。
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

    /// BOM が2つ続くファイルも、先頭に `U+FEFF` を残さずに開く。
    ///
    /// `Encoding::decode` が消費する BOM は先頭の1つだけ。残った `U+FEFF` を `tsshogi` に渡すと、
    /// 1行目がどの行パターンにも当たらない。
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

    /// 復号できなかった棋譜の失敗は、そのファイルを名指しする。
    /// `fs::read` が落ちたときは `path` を載せない（`FsError::from` は付けない）。
    #[test]
    fn an_unreadable_kifu_is_named_in_the_error() {
        let dir = test_support::dir::temp_dir("unreadable");
        let path = dir.join("broken.csa");
        fs::write(&path, [0x81u8, 0xFF, 0xFE, 0x81, 0xFF]).expect("書けない");

        let err = read_text_portable(&path).expect_err("化けた文字列を返した");
        assert_eq!(err.path, Some(path.to_string_lossy().to_string()));

        fs::remove_dir_all(&dir).ok();
    }

    /// 新規作成で書く本文が、`tests/fixtures/new_kifu_files.json` の `files` と同じ行でできている。
    ///
    /// 画面は指し手の無い本文を、0手の棋譜に書かれうる行だけでできているときに限って開く
    /// （`src/entities/kifu/lib/movelessKifu.ts`）。同じ fixture を `newKifuFixture.ratchet.test.ts` が開くので、
    /// ここが落ちたまま fixture だけ直すと、作った棋譜を画面が断るかが TS 側で分かる。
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
                let mut spelled = jkf.clone();
                let content = spell_new_kifu(&mut spelled, Path::new(&format!("新規.{ext}")))
                    .unwrap_or_else(|e| panic!("{label} の {ext} を書き出せない: {e:?}"));

                // ヘッダの順は移行の前の書き手（converter）が `HashMap` で決めていたので、行の集まりで比べる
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
                     `npm run test` で newKifuFixture.ratchet.test.ts が通る（作った棋譜を画面が開ける）ことを確かめる"
                );
            }

            // JKF は本文の行で比べられない（ヘッダの順で末尾のカンマが動く）ので、読み戻して開始局面のコメントを見る
            let mut spelled = jkf.clone();
            let content = spell_new_kifu(&mut spelled, Path::new("新規.jkf"))
                .unwrap_or_else(|e| panic!("{label} の jkf を書き出せない: {e:?}"));
            let written: serde_json::Value =
                serde_json::from_str(&content).expect("書いた jkf が JSON でない");
            assert_eq!(
                written["moves"][0]["comments"], case["jkf"]["moves"][0]["comments"],
                "{label} の jkf: 開始局面のコメントが fixture と違う"
            );
        }
    }

    /// `tests/fixtures/` の往復の fixture の `jkf` を CSA で書くと、`csa` の行と同じになることを見る。
    ///
    /// 画面がその `csa` を読むと同じ JKF に戻ることは、fixture ごとの TS のテストが見る。
    /// 2つが揃うと、CSA で保存を何回くり返しても fixture が固定した部分は変わらない。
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

        let content = spell_for_extension(&jkf, Path::new("a.csa")).expect("CSA を書けない");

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
            "csaCommentRoundTrip.ratchet.test.ts",
        );
    }

    /// 棋譜のタグ（ヘッダの `tags`）を KIF・KI2・JKF で書くと、`kifu_tags_round_trip.json` の本文になる。
    ///
    /// その本文を画面が開くと同じタグに戻ることは `kifuTagsRoundTrip.ratchet.test.ts` が見る。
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
            let content = spell_for_extension(&jkf, Path::new(&format!("a.{ext}")))
                .unwrap_or_else(|e| panic!("{ext} を書き出せない: {e:?}"));
            // ヘッダの順は移行の前の書き手（converter）が `HashMap` で決めていたので、行の集まりで比べる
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
                 `npm run test` で kifuTagsRoundTrip.ratchet.test.ts が通る（画面が同じタグに読み戻す）ことを確認する"
            );
        }

        let content = spell_for_extension(&jkf, Path::new("a.jkf")).expect("jkf を書き出せない");
        let written: serde_json::Value =
            serde_json::from_str(&content).expect("書いた jkf が JSON でない");
        assert_eq!(written["header"]["tags"], fixture["jkf"]["header"]["tags"]);
    }

    #[test]
    fn csa_header_matches_the_shared_round_trip() {
        assert_csa_matches_round_trip_fixture(
            "csa_header_round_trip.json",
            "csaHeaderRoundTrip.ratchet.test.ts",
        );
    }
}
