//! JKF を各形式の本文にする。**正規化するかどうかで2本ある。**

use oxshogi::Jkf;
use std::path::Path;

use ::fs::write::atomic_write;

use crate::kifu::export::{export_kifu, normalized, KifuFormat};

/// JKF を `format` の形式の本文にし、`file_path` へ書き出す。
///
/// **正規化しない。** JKF の形式は受けたまま書く。正規化してから本文にするのは
/// [`convert_jkf_to_string_internal`]。知らない形式は書かずに失敗する。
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

/// JKF を正規化してから `format` の形式の本文にする。正規化した結果は `jkf` に残る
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

    /// 読み戻せなかった理由。読み手ごとに型が違うので文にする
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

    /// 後手番の任意局面。`手合割：その他` + 盤面 + 「後手番」で手番が決まる。
    ///
    /// 駒を取る手にしてあるのは、正規化が `capture` を埋めるため。
    /// 埋まる欄が無いと「正規化していない JKF」を作れない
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

    /// 成る手を含む平手の棋譜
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

    /// 名前のある駒落ちは、局面図でなく手合割の名前で書き、開き直しても同じ名前で読める。
    /// 局面図で書くと、手合割の名前を持たない読み手（v0.4.x の tsshogi など）とで開く局面の扱いが変わる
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

    /// 「後手番」を書くのは oxshogi の書き手の仕事で、こちらは足さない。
    ///
    /// 2行になると **KI2 は指し手行が読めなくなり**、保存したファイルが開けなくなる
    /// （KIF は2行でも読めてしまうので、KIF だけでは気付けない）。
    /// 行数を数えるのは、こちら側で足す実装が入ったときにここで止めるため。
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

    /// ディスクへ書く経路は正規化しない。書いたものにそれが出る。
    ///
    /// `write_kifu_file_internal` は `convert_jkf_to_string_internal` と違って正規化しない。
    /// KIF・KI2・CSA は oxshogi が手の移動元・移動先・成るから木を組んで書くので、`same`・`capture`・`relative` を
    /// 落としても本文は変わらない。落としたことが出るのは `jkf` 形式だけ（受け取った JKF をそのまま JSON にする）。
    /// `promote` を落とした場合は `a_dropped_promotion_changes_the_move_that_is_written` が見る。
    #[test]
    fn the_write_path_does_not_normalize_and_the_json_shows_it() {
        let dir = temp_dir("write");

        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");
        // webview が組む形に戻す。正規化が局面から計算し直す欄を落とす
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

        // 書かない側: 落としたまま出る
        let path = dir.join("gote.jkf");
        write_kifu_file_internal(&stripped, &path, "jkf").expect("書き出し");
        let on_disk = std::fs::read_to_string(&path).expect("読み取り");
        // 「無いこと」だけを見ると、**空ファイルが一番簡単にそれを満たす**。
        // 中身があることを対で見る
        assert!(
            on_disk.contains("\"moves\""),
            "JSON に中身が無い:\n{on_disk}"
        );
        assert!(
            !on_disk.contains("capture"),
            "書き込み経路が正規化している:\n{on_disk}"
        );

        // 呼ぶ側: 埋め直される。両者が同じなら、この非対称は消えている
        let mut converted = stripped.clone();
        let via_convert = convert_jkf_to_string_internal(&mut converted, "jkf").expect("変換");
        assert!(
            via_convert.contains("capture"),
            "正規化する側が埋め直していない:\n{via_convert}"
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    /// `promote` が欠けた JKF を渡すと、書かれる手が変わる。
    ///
    /// oxshogi の JKF の読み手は `promote` を局面から作り直さず、欄が `true` のときだけ成る。
    /// 欠けた成りは黙って不成として書かれる。届く JKF に `promote` が入っているかは webview 側しだいで、
    /// ここは欠けた場合に何が起きるかを固定する。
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

    /// ディスクへ書いたものが読み戻せる。
    ///
    /// `atomic_write` に届くバイト列を見ているのはこのテストだけ。
    #[test]
    fn what_the_write_path_puts_on_disk_can_be_read_back() {
        let dir = temp_dir("write-roundtrip");
        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");
        let moves = source.moves.len();

        type Reparse = fn(&str) -> Result<Jkf, ParseError>;
        // 4形式とも見る。1つでも抜くと、その形式の書き手（`export_kif` など）を取り違える変更が
        // 素通りする（`.csa` に KIF を書いても気付けない）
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

        // 知らない形式は書かずに失敗する。書いてしまうと中身の無いファイルが残る
        let path = dir.join("gote.xxx");
        write_kifu_file_internal(&source, &path, "xxx").expect_err("未対応の形式は失敗すること");
        assert!(!path.exists(), "失敗したのにファイルができている");

        std::fs::remove_dir_all(&dir).ok();
    }

    /// 形式の名前は大文字でも読み、`JSON` でも JKF として読めるものを書く。書けなかったことは隠さない
    #[test]
    fn the_format_name_is_read_loosely_and_a_failed_write_is_reported() {
        let dir = temp_dir("write-loose");
        let source = parse_kif_str(GOTE_START_KIF).expect("後手番の KIF が読めること");

        let path = dir.join("gote.jkf");
        write_kifu_file_internal(&source, &path, "JSON").expect("JSON は jkf と同じ");
        let written = std::fs::read_to_string(&path).expect("読み取り");
        parse_jkf_str(&written).expect("JKF として読めること");

        // 行き先にフォルダが在ると書けない。書けなかったのに `Ok` を返すと、保存できたように見える
        let occupied = dir.join("gote.kif");
        std::fs::create_dir(&occupied).expect("フォルダを置けない");
        write_kifu_file_internal(&source, &occupied, "kif").expect_err("書けなかったのに Ok");

        std::fs::remove_dir_all(&dir).ok();
    }

    /// CSA を書く3本の経路が、どれも画面が読み戻せる形でコメントを書く。
    ///
    /// 1要素に改行が混ざっていても、行ごとに `'*` を付け、空の行は書かない。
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

    /// 対局の終局を記録先に書く7種の特殊な手が、kif・csa・jkf に書いて読み戻しても同じ手のまま残る。
    ///
    /// 記録の書き手（`features/game-record`）が書くのはこの経路（`write_kifu_file_internal`）で、
    /// 形式は kif・csa・jkf の3つ（`docs/spec/features/game-play.md` の「棋譜に書く結果」）。
    /// 1手も指さずに終わった対局も書くので、開始局面の直後に置いた形も見る。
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

    /// 保存した本文を、ヘッダの行の集まりと、残りの行の並びに分ける。JKF は JSON の値にする。
    ///
    /// KIF・KI2 のヘッダの順は、移行の前の書き手（converter）が `HashMap` で保存のたびに変えていた。
    /// ヘッダは先頭から続く `：` を含む行で、`手数----` の行（KIF）や最初の手（KI2）で終わる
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

    /// `tests/fixtures/kifu_save_round_trip.json` の `jkf` を保存すると、`saved` の本文になる。
    ///
    /// 開いた棋譜は開いた形式で、編集した棋譜は KIF で書く（盤に載せた元が KIF なので）。
    /// 画面がその本文を開き直すと同じ JKF に戻ることと、編集が `jkf` を渡すことは
    /// TS の `kifuSaveRoundTrip.check.test.ts`・`editSaveRoundTrip.check.test.tsx`・
    /// `recordSaveRoundTrip.check.test.ts` が見る。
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

    /// `tests/fixtures/kifu_save_round_trip.json` の `samples`（駒落ち・特殊な手・深い分岐・
    /// コメントの多い棋譜）の `jkf` を、その題材の形式で保存すると `saved` の本文になる。
    ///
    /// **題材は保存のコマンドの要求（`WriteKifuRequest`）として読む。** 書き手の JKF の型を
    /// 名指しすると、書き手を替えたときにこのテストも書き換えることになる。コマンドそのものは
    /// `AppHandle` を要るので、コマンドが置き場を検査した後に呼ぶ関数を呼ぶ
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

/// 移行の前の版（converter で読む）が、oxshogi で書いた本文を読めるか（`docs/MIGRATION.md` の自動の比べの5）。
///
/// 前の版に戻した利用者が、新しい版で保存した棋譜を開けることを見る。最後の周を載せた安定版を1つ出した後に消す
#[cfg(test)]
mod previous_version_reads {
    use super::*;
    use crate::kifu::export::{export_kifu, KifuFormat};
    use shogi_kifu_converter_obsshogi::parser::{
        parse_csa_str, parse_jkf_str, parse_ki2_str, parse_kif_str,
    };

    /// 本文を converter で読み、oxshogi で木にしてから JKF に書き直す。手の欄は局面から作り直されるので、
    /// 書き手ごとの欄の有無に依らずに比べられる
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
            // converter は `'*` の行を `*` を残したコメントに読む。前の版の画面（tsshogi）は `*` を外して読む。
            // 書き手を替える前から同じ読み方なので、移行の違いに数えない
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
