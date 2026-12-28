//! 形式の名前で指定した、棋譜の変換と書き込み。

use oxshogi::Jkf;
use std::path::Path;

use ::fs::write::atomic_write;

use crate::kifu::export::{export_kifu, normalized, KifuFormat};

/// `jkf` を `format` の形式に変換して、`file_path` のファイルを置き換える。`jkf` を正規化しない。
///
/// パスを検査しない。呼び出し側が、`file_path` がワークスペースの中にあることを検査する。
///
/// # エラー
///
/// `format` が未対応の場合、変換できない場合、書き込みに失敗した場合に返す。どの場合も、
/// 既存のファイルは変更しない。
pub fn write_kifu_file_internal<P: AsRef<Path>>(
    jkf: &Jkf,
    file_path: P,
    format: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let format = KifuFormat::from_name(format).ok_or_else(|| format!("未対応の形式: {format}"))?;
    let content = export_kifu(jkf, format)?;

    atomic_write(file_path.as_ref(), content.as_bytes())?;
    Ok(())
}

/// `jkf` を正規化した値に置き換えてから、`format` の形式の文字列に変換して返す。
///
/// # エラー
///
/// `format` が未対応の場合、正規化できない場合、変換できない場合に返す。変換できない場合は、
/// `jkf` は正規化した値になっている。
pub fn convert_jkf_to_string_internal(
    jkf: &mut Jkf,
    format: &str,
) -> Result<String, Box<dyn std::error::Error>> {
    let format = KifuFormat::from_name(format).ok_or_else(|| format!("未対応の形式: {format}"))?;
    *jkf = normalized(jkf).map_err(|e| format!("正規化エラー: {e}"))?;
    Ok(export_kifu(jkf, format)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kifu::commands::WriteKifuRequest;
    use oxshogi::{
        export_jkf, import_csa, import_jkf_string, import_ki2, import_kif, JkfColor as Color,
    };
    use test_support::dir::temp_dir;

    type ParseError = String;

    fn parse_kif_str(text: &str) -> Result<Jkf, ParseError> {
        import_kif(text)
            .map(|read| export_jkf(&read.record))
            .map_err(|e| e.to_string())
    }

    fn parse_ki2_str(text: &str) -> Result<Jkf, ParseError> {
        import_ki2(text)
            .map(|read| export_jkf(&read.record))
            .map_err(|e| e.to_string())
    }

    fn parse_csa_str(text: &str) -> Result<Jkf, ParseError> {
        import_csa(text)
            .map(|read| export_jkf(&read.record))
            .map_err(|e| e.to_string())
    }

    fn parse_jkf_str(text: &str) -> Result<Jkf, ParseError> {
        import_jkf_string(text)
            .map(|record| export_jkf(&record))
            .map_err(|e| e.to_string())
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

    const PROMOTION_KIF: &str = "\
手合割：平手
手数----指手---------消費時間--
   1 ７六歩(77)   ( 0:01/00:00:01)
   2 ３四歩(33)   ( 0:01/00:00:02)
   3 ２二角成(88)   ( 0:01/00:00:03)
   4 同　銀(31)   ( 0:01/00:00:04)
";

    fn initial_color(jkf: &Jkf) -> Option<Color> {
        jkf.initial.as_ref()?.data.as_ref().map(|d| d.color)
    }

    #[test]
    fn a_named_handicap_is_written_and_reopened_by_its_name() {
        type Reader = fn(&str) -> Result<Jkf, ParseError>;
        let formats: [(KifuFormat, Reader); 3] = [
            (KifuFormat::Kif, parse_kif_str),
            (KifuFormat::Ki2, parse_ki2_str),
            (KifuFormat::Jkf, parse_jkf_str),
        ];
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
            for (format, read) in formats {
                let written = export_kifu(&jkf, format).expect("書ける");
                if format == KifuFormat::Jkf {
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
                        "{format:?}\n{written}"
                    );
                    assert!(!written.contains("後手の持駒"), "{format:?}\n{written}");
                }
                let reopened = read(&written).expect("開き直せる");
                assert_eq!(
                    reopened
                        .initial
                        .as_ref()
                        .map(|initial| initial.preset.as_str()),
                    Some(preset),
                    "{format:?}\n{written}"
                );
            }
        }
    }

    #[test]
    fn gote_start_is_written_once_and_survives_a_round_trip() {
        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");
        assert_eq!(initial_color(&source), Some(Color::White));
        let moves = source.moves.len();

        type Reparse = fn(&str) -> Result<Jkf, ParseError>;
        for (format, reparse) in [
            ("kif", parse_kif_str as Reparse),
            ("ki2", parse_ki2_str as Reparse),
        ] {
            let mut jkf = source.clone();
            let out = convert_jkf_to_string_internal(&mut jkf, format)
                .unwrap_or_else(|e| panic!("{format} への変換: {e}"));

            assert_eq!(
                out.matches("後手番").count(),
                1,
                "{format} の「後手番」が1行でない:\n{out}"
            );

            let back = reparse(&out).unwrap_or_else(|e| panic!("{format} の読み戻し: {e}"));
            assert_eq!(initial_color(&back), Some(Color::White), "{format} の手番");
            assert_eq!(back.moves.len(), moves, "{format} の指し手が落ちた");
        }
    }

    #[test]
    fn the_write_path_does_not_normalize_and_the_json_shows_it() {
        let dir = temp_dir("write");

        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");
        let mut stripped = source.clone();
        let mut dropped = 0;
        for mf in stripped.moves.iter_mut().skip(1) {
            if let Some(mv) = &mut mf.recorded_move {
                dropped += usize::from(mv.capture.is_some());
                mv.same = None;
                mv.promote = None;
                mv.capture = None;
                mv.relative = None;
            }
        }
        assert!(dropped > 0, "落とす欄が1つも埋まっていない");

        let path = dir.join("gote.jkf");
        write_kifu_file_internal(&stripped, &path, "jkf").expect("書き出し");
        let on_disk = std::fs::read_to_string(&path).expect("読み取り");
        assert!(
            on_disk.contains("\"moves\""),
            "JSON に中身が無い:\n{on_disk}"
        );
        assert!(
            !on_disk.contains("capture"),
            "書き込み経路が正規化している:\n{on_disk}"
        );

        let mut converted = stripped.clone();
        let via_convert = convert_jkf_to_string_internal(&mut converted, "jkf").expect("変換");
        assert!(
            via_convert.contains("capture"),
            "正規化する側が埋め直していない:\n{via_convert}"
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_dropped_promotion_changes_the_move_that_is_written() {
        let dir = temp_dir("dropped-promotion");

        let source = parse_kif_str(PROMOTION_KIF).expect("成る手のある KIF が読めること");
        let promoted = source
            .moves
            .iter()
            .filter(|mf| {
                mf.recorded_move
                    .as_ref()
                    .is_some_and(|mv| mv.promote == Some(true))
            })
            .count();
        assert!(promoted > 0, "成る手が題材に入っていない");

        let mut stripped = source.clone();
        for mf in stripped.moves.iter_mut().skip(1) {
            if let Some(mv) = &mut mf.recorded_move {
                mv.promote = None;
            }
        }

        let path = dir.join("kept.kif");
        write_kifu_file_internal(&source, &path, "kif").expect("書き出し");
        let kept = std::fs::read_to_string(&path).expect("読み取り");
        assert!(kept.contains('成'), "元の棋譜に成が無い:\n{kept}");

        let path = dir.join("dropped.kif");
        write_kifu_file_internal(&stripped, &path, "kif").expect("書き出し");
        let dropped = std::fs::read_to_string(&path).expect("読み取り");
        assert!(
            !dropped.contains('成'),
            "promote を落としても成が残った。書き出しが局面から作り直すようになったので、\
             このテストと doc の表を見直すこと:\n{dropped}"
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn what_the_write_path_puts_on_disk_can_be_read_back() {
        let dir = temp_dir("write-roundtrip");
        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");
        let moves = source.moves.len();

        type Reparse = fn(&str) -> Result<Jkf, ParseError>;
        for (format, reparse) in [
            ("kif", parse_kif_str as Reparse),
            ("ki2", parse_ki2_str as Reparse),
            ("csa", parse_csa_str as Reparse),
            ("jkf", parse_jkf_str as Reparse),
        ] {
            let path = dir.join(format!("gote.{format}"));
            write_kifu_file_internal(&source, &path, format)
                .unwrap_or_else(|e| panic!("{format} の書き出し: {e}"));

            let written = std::fs::read_to_string(&path).expect("読み取り");
            let back = reparse(&written).unwrap_or_else(|e| panic!("{format} の読み戻し: {e}"));
            assert_eq!(initial_color(&back), Some(Color::White), "{format} の手番");
            assert_eq!(back.moves.len(), moves, "{format} の指し手が落ちた");
        }

        let path = dir.join("gote.xxx");
        write_kifu_file_internal(&source, &path, "xxx").expect_err("未対応の形式は失敗すること");
        assert!(!path.exists(), "失敗したのにファイルができている");

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn the_format_name_is_read_loosely_and_a_failed_write_is_reported() {
        let dir = temp_dir("write-loose");
        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");

        let path = dir.join("gote.jkf");
        write_kifu_file_internal(&source, &path, "JSON").expect("JSON は jkf と同じ");
        let written = std::fs::read_to_string(&path).expect("読み取り");
        parse_jkf_str(&written).expect("JKF として読めること");

        let occupied = dir.join("gote.kif");
        std::fs::create_dir(&occupied).expect("フォルダを置けない");
        write_kifu_file_internal(&source, &occupied, "kif").expect_err("書けなかったのに Ok");

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn every_csa_path_writes_comments_the_viewer_reads() {
        let mut source = parse_csa_str("V2.2\nPI\n+\n+7776FU\n").expect("CSA が読めること");
        source.moves[0].comments = Some(vec!["初期局面".to_owned()]);
        source.moves[1].comments = Some(vec![
            "* 30 -3334FU".to_owned(),
            "1行目\n\n2行目\r3行目".to_owned(),
        ]);
        let expected = [
            "'*初期局面",
            "'** 30 -3334FU",
            "'*1行目",
            "'*2行目",
            "'*3行目",
        ];
        let comment_lines = |content: &str| -> Vec<String> {
            content
                .lines()
                .filter(|l| l.starts_with('\''))
                .map(str::to_owned)
                .collect()
        };

        let dir = temp_dir("csa-comments");
        let saved = dir.join("saved.csa");
        write_kifu_file_internal(&source, &saved, "csa").expect("書き出し");
        assert_eq!(
            comment_lines(&std::fs::read_to_string(&saved).expect("読み戻し")),
            expected,
            "保存（write_kifu_file_internal）"
        );

        let converted = convert_jkf_to_string_internal(&mut source.clone(), "csa").expect("変換");
        assert_eq!(
            comment_lines(&converted),
            expected,
            "文字列への変換（convert_jkf_to_string_internal）"
        );

        let created = crate::workspace::record::export_for_extension(&source, &dir.join("new.csa"))
            .expect("作成と取り込み");
        assert_eq!(
            comment_lines(&created),
            expected,
            "作成と取り込み（export_for_extension）"
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn every_special_move_a_game_ends_with_survives_a_round_trip() {
        let dir = temp_dir("special-round-trip");
        const SPECIALS: [&str; 7] = [
            "TORYO",
            "TIME_UP",
            "TSUMI",
            "SENNICHITE",
            "JISHOGI",
            "KACHI",
            "CHUDAN",
        ];
        const FIRST_MOVE: &str =
            r#"{"move":{"from":{"x":7,"y":7},"to":{"x":7,"y":6},"piece":"FU","color":0}},"#;

        type Reparse = fn(&str) -> Result<Jkf, ParseError>;
        for special in SPECIALS {
            for before in [FIRST_MOVE, ""] {
                let text = format!(
                    r#"{{"header":{{}},"moves":[{{}},{before}{{"special":"{special}"}}]}}"#
                );
                let source =
                    parse_jkf_str(&text).unwrap_or_else(|e| panic!("{special} の JKF: {e}"));
                let expected = source.moves.last().and_then(|mf| mf.special.clone());
                assert!(expected.is_some(), "{special} が特殊な手として読めない");

                for (format, reparse) in [
                    ("kif", parse_kif_str as Reparse),
                    ("csa", parse_csa_str as Reparse),
                    ("jkf", parse_jkf_str as Reparse),
                ] {
                    let path = dir.join(format!("ended.{format}"));
                    write_kifu_file_internal(&source, &path, format)
                        .unwrap_or_else(|e| panic!("{special} を {format} へ書く: {e}"));
                    let written = std::fs::read_to_string(&path).expect("読み取り");
                    let back = reparse(&written).unwrap_or_else(|e| {
                        panic!("{special} の {format} の読み戻し: {e}\n{written}")
                    });

                    assert_eq!(
                        back.moves.len(),
                        source.moves.len(),
                        "{special} の {format} で手の数が変わった\n{written}"
                    );
                    assert_eq!(
                        back.moves.last().and_then(|mf| mf.special.clone()),
                        expected,
                        "{special} の {format} で最後の手が変わった\n{written}"
                    );
                }
            }
        }

        std::fs::remove_dir_all(&dir).ok();
    }

    fn comparable(format: &str, content: &str) -> (Vec<String>, Vec<String>, serde_json::Value) {
        if format == "jkf" {
            let value = serde_json::from_str(content).expect("書いた jkf が JSON でない");
            return (Vec::new(), Vec::new(), value);
        }
        let lines: Vec<String> = content.lines().map(str::to_owned).collect();
        let split = if format == "csa" {
            0
        } else {
            lines.iter().take_while(|line| line.contains('：')).count()
        };
        let mut header = lines[..split].to_vec();
        header.sort_unstable();
        (header, lines[split..].to_vec(), serde_json::Value::Null)
    }

    #[test]
    fn saved_files_match_the_shared_round_trip() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/kifu_save_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let dir = temp_dir("save-round-trip");

        let opened = fixture["opened"].as_object().expect("opened が無い");
        let edits = fixture["edits"].as_object().expect("edits が無い");
        let cases = opened
            .iter()
            .map(|(format, case)| (format!("opened.{format}"), format.as_str(), case))
            .chain(
                edits
                    .iter()
                    .map(|(name, case)| (format!("edits.{name}"), "kif", case)),
            );

        let mut seen = 0;
        for (label, format, case) in cases {
            let jkf: Jkf = serde_json::from_value(case["jkf"].clone()).expect("jkf が読めない");
            let file = dir.join(format!("saved.{format}"));
            write_kifu_file_internal(&jkf, &file, format)
                .unwrap_or_else(|e| panic!("{label} を {format} で書けない: {e}"));
            let written = std::fs::read_to_string(&file).expect("読み取り");

            let expected: Vec<&str> = case["saved"]
                .as_array()
                .expect("saved が配列でない")
                .iter()
                .map(|line| line.as_str().expect("行が文字列でない"))
                .collect();
            assert_eq!(
                comparable(format, &written),
                comparable(format, &expected.join("\n")),
                "{label}: 保存した本文が fixture の saved と違う。saved を作り直したら、\
                 `npm run test` で kifuSaveRoundTrip.check.test.ts が通る（画面が同じ JKF に読み戻す）ことを確認する\n{written}"
            );
            seen += 1;
        }
        assert_eq!(seen, 4 + edits.len(), "opened は4形式を並べる");

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn added_samples_match_the_shared_round_trip() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/kifu_save_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let samples = fixture["samples"].as_object().expect("samples が無い");
        let dir = temp_dir("save-round-trip-samples");

        for (name, case) in samples {
            let format = case["format"].as_str().expect("format が無い");
            let file = dir.join(format!("saved.{format}"));
            let request: WriteKifuRequest = serde_json::from_value(serde_json::json!({
                "jkf": case["jkf"],
                "file_path": file,
                "format": format,
            }))
            .expect("保存の要求として読めない");
            write_kifu_file_internal(&request.jkf, &request.file_path, &request.format)
                .unwrap_or_else(|e| panic!("{name} を {format} で書けない: {e}"));
            let written = std::fs::read_to_string(&file).expect("読み取り");

            let expected: Vec<&str> = case["saved"]
                .as_array()
                .expect("saved が配列でない")
                .iter()
                .map(|line| line.as_str().expect("行が文字列でない"))
                .collect();
            assert_eq!(
                comparable(format, &written),
                comparable(format, &expected.join("\n")),
                "{name}: 保存した本文が fixture の saved と違う\n{written}"
            );
        }
        assert_eq!(samples.len(), 7, "題材の数が変わった");

        std::fs::remove_dir_all(&dir).ok();
    }
}

#[cfg(test)]
mod previous_version_reads {
    use super::*;
    use crate::kifu::export::{export_kifu, KifuFormat};
    use shogi_kifu_converter_obsshogi::parser::{
        parse_csa_str, parse_jkf_str, parse_ki2_str, parse_kif_str,
    };

    fn read_by_previous_version(format: KifuFormat, text: &str) -> Jkf {
        let read = match format {
            KifuFormat::Kif => parse_kif_str(text),
            KifuFormat::Ki2 => parse_ki2_str(text),
            KifuFormat::Csa => parse_csa_str(text),
            KifuFormat::Jkf => parse_jkf_str(text),
        }
        .unwrap_or_else(|e| panic!("前の版が読めない: {e}\n{text}"));
        let mut read = read;
        if format == KifuFormat::Csa {
            for comment in read
                .moves
                .iter_mut()
                .filter_map(|entry| entry.comments.as_mut())
                .flatten()
            {
                if let Some(rest) = comment.strip_prefix('*') {
                    *comment = rest.to_owned();
                }
            }
        }
        as_written(&serde_json::from_value(serde_json::to_value(read).expect("JSON")).expect("JKF"))
    }

    fn as_written(jkf: &Jkf) -> Jkf {
        crate::kifu::export::normalized(jkf).expect("木を組める")
    }

    #[test]
    fn the_previous_version_reads_what_oxshogi_writes() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/kifu_save_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let mut cases = Vec::new();
        for (name, case) in fixture["opened"].as_object().expect("opened") {
            cases.push((format!("opened.{name}"), name.clone(), case));
        }
        for (name, case) in fixture["edits"].as_object().expect("edits") {
            cases.push((format!("edits.{name}"), "kif".to_owned(), case));
        }
        for (name, case) in fixture["samples"].as_object().expect("samples") {
            let format = case["format"].as_str().expect("format").to_owned();
            cases.push((format!("samples.{name}"), format, case));
        }

        for (label, format, case) in cases {
            let format = KifuFormat::from_name(&format).expect("形式");
            let jkf: Jkf = serde_json::from_value(case["jkf"].clone()).expect("jkf が読めない");
            let written = export_kifu(&jkf, format).expect("書ける");
            let read = read_by_previous_version(format, &written);
            assert_eq!(
                serde_json::to_value(&read).expect("JSON"),
                serde_json::to_value(as_written(&jkf)).expect("JSON"),
                "{label}: 前の版が読んだ棋譜が、書く前と違う\n{written}"
            );
        }
    }
}
