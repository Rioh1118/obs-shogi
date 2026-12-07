//! 棋譜のヘッダ（対局者・棋戦・対局日など）だけを読む。
//!
//! 棋譜検索が、名前で引けない棋譜を欄で引くために使う。**索引は作らない。**
//! 開くたびにその場で読み、結果は webview がメモリに持つ
//! （`docs/spec/screens/file-search.md` の「読み込み」）。
//!
//! 指し手は読まない。読むのはヘッダの終わり（最初の指し手か `手数` の行）まで。
//! 欄の名前は KIF の綴り（`先手`・`後手`・`棋戦`・`開始日時`・`戦型`…）に揃える。
//! CSA と JKF の欄もこの綴りへ写すので、受け手は形式を見ずに済む。

use std::fs;
use std::path::Path;

use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::lowercase_extension;
use kifu_text::decode_kifu;
use serde::Serialize;

/// 棋譜1本を読んだ結果。
///
/// 読めなかった棋譜も1件として返す。落とすと、棋譜検索が「当たらない」と
/// 「読めなかった」を言い分けられない（同じ仕様の「読めなかった棋譜」）。
#[derive(Serialize, Debug, Clone)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum HeaderRead {
    /// 読めた。`fields` はファイルに書いてある順で、同じ欄が2度出たら両方を残す
    Read {
        path: String,
        fields: Vec<(String, String)>,
    },
    Failed {
        path: String,
        error: FsError,
    },
}

/// `path` の棋譜を読み、ヘッダの欄を返す。
pub fn read_headers(path: &Path) -> HeaderRead {
    let shown = path.to_string_lossy().to_string();
    match read_fields(path) {
        Ok(fields) => HeaderRead::Read {
            path: shown,
            fields,
        },
        Err(error) => HeaderRead::Failed {
            path: shown.clone(),
            error: error.with_path(shown),
        },
    }
}

fn read_fields(path: &Path) -> Result<Vec<(String, String)>, FsError> {
    let bytes = fs::read(path).map_err(FsError::from)?;
    // 画面で開くときと同じ復号を通す（`workspace::record` の `read_text_portable`）。
    // 別の復号にすると、棋譜検索に出る名前と、開いた盤に出る名前が食い違う
    let Some(decoded) = decode_kifu(&bytes) else {
        return Err(FsError::new(
            FsErrorCode::KifuParseFailed,
            "no candidate encoding decodes this file without errors",
        ));
    };
    let text = decoded
        .text
        .strip_prefix('\u{feff}')
        .unwrap_or(&decoded.text);

    Ok(match lowercase_extension(path).as_deref() {
        Some("csa") => csa_fields(text),
        Some("jkf") => jkf_fields(text)?,
        _ => kif_fields(text),
    })
}

/// KIF と KI2 のヘッダ。`欄：値`（全角か半角のコロン）の行を、最初の指し手まで読む。
///
/// `*` で始まるヘッダのコメント（`*将棋DB2の戦型：相掛かり`）も欄として返す。
/// 細かい戦型がここにしか無い棋譜があるため。`*` は欄の名前に残し、受け手が見分ける。
fn kif_fields(text: &str) -> Vec<(String, String)> {
    let mut fields = Vec::new();
    for line in text.lines() {
        let line = line.trim_end();
        if is_kif_move_line(line) {
            break;
        }
        if line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = split_field(line) else {
            continue;
        };
        fields.push((key.to_owned(), value.to_owned()));
    }
    fields
}

/// ヘッダの終わりを告げる行か。
///
/// 数字は ASCII だけを見る。KIF の手数は ASCII で書かれ、盤面図の行（`|` の後の `一`）や
/// 筋の見出し（`  ９ ８ ７`）は全角で書かれる。`char::is_numeric` は全角の数字にも真を返すので、
/// それで見ると盤面図のある棋譜で `先手：` の前に読み止める。
fn is_kif_move_line(line: &str) -> bool {
    let head = line.trim_start();
    head.starts_with("手数")
        || head.starts_with(|c: char| c.is_ascii_digit())
        || head.starts_with(['▲', '△', '☗', '☖'])
}

fn split_field(line: &str) -> Option<(&str, &str)> {
    let at = line.find(['：', ':'])?;
    let key = line[..at].trim();
    if key.is_empty() {
        return None;
    }
    let sep_len = line[at..].chars().next().map_or(1, char::len_utf8);
    Some((key, line[at + sep_len..].trim()))
}

/// CSA のヘッダ。対局者（`N+` / `N-`）と `$` の欄を KIF の綴りへ写す。
fn csa_fields(text: &str) -> Vec<(String, String)> {
    let mut fields = Vec::new();
    // CSA は1行に `,` で複数の文を書ける
    for stmt in text.lines().flat_map(|line| line.split(',')) {
        let stmt = stmt.trim();
        if stmt.starts_with(['+', '-']) && stmt[1..].starts_with(|c: char| c.is_ascii_digit()) {
            break;
        }
        if let Some(name) = stmt.strip_prefix("N+") {
            fields.push(("先手".to_owned(), name.trim().to_owned()));
        } else if let Some(name) = stmt.strip_prefix("N-") {
            fields.push(("後手".to_owned(), name.trim().to_owned()));
        } else if let Some(rest) = stmt.strip_prefix('$') {
            let Some((key, value)) = rest.split_once(':') else {
                continue;
            };
            let key = match key {
                "EVENT" => "棋戦",
                "START_TIME" => "開始日時",
                "END_TIME" => "終了日時",
                "SITE" => "場所",
                "OPENING" => "戦型",
                "TIME_LIMIT" => "持ち時間",
                other => other,
            };
            fields.push((key.to_owned(), value.trim().to_owned()));
        }
    }
    fields
}

/// JKF のヘッダ。`header` の中の文字列の欄だけを返す。
fn jkf_fields(text: &str) -> Result<Vec<(String, String)>, FsError> {
    let value: serde_json::Value = serde_json::from_str(text)
        .map_err(|e| FsError::new(FsErrorCode::KifuParseFailed, e.to_string()))?;
    let Some(header) = value.get("header").and_then(|h| h.as_object()) else {
        return Ok(Vec::new());
    };
    Ok(header
        .iter()
        .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.trim().to_owned())))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::dir::temp_dir;

    fn pairs(fields: &[(String, String)]) -> Vec<(&str, &str)> {
        fields
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect()
    }

    #[test]
    fn kif_reads_fields_until_the_first_move() {
        let text = "開始日時：2024/08/31 10:00:00\n棋戦：ABEMAトーナメント2024 [本戦]\n手合割：平手\n先手：藤井聡太\n後手：増田康宏\n*将棋DB2の戦型：相掛かり\n戦型：角換わり\n手数----指手---------消費時間--\n   1 ２六歩(27)\n*指し手のコメント：ここは読まない\n";
        assert_eq!(
            pairs(&kif_fields(text)),
            vec![
                ("開始日時", "2024/08/31 10:00:00"),
                ("棋戦", "ABEMAトーナメント2024 [本戦]"),
                ("手合割", "平手"),
                ("先手", "藤井聡太"),
                ("後手", "増田康宏"),
                ("*将棋DB2の戦型", "相掛かり"),
                ("戦型", "角換わり"),
            ]
        );
    }

    /// 盤面図の筋の見出しは全角の数字で始まる。ASCII でない数字で止めると、その後の対局者を落とす
    #[test]
    fn a_board_diagram_does_not_end_the_header() {
        let text = "後手の持駒：なし\n  ９ ８ ７ ６ ５ ４ ３ ２ １\n+---------------------------+\n|v香v桂 ・ ・ ・ ・ ・v桂v香|一\n先手の持駒：なし\n先手：甲\n後手：乙\n手数----指手---------消費時間--\n";
        let fields = kif_fields(text);
        assert!(pairs(&fields).contains(&("先手", "甲")));
        assert!(pairs(&fields).contains(&("後手", "乙")));
    }

    #[test]
    fn ki2_stops_at_the_first_move_mark() {
        let text = "先手：甲\n後手：乙\n▲７六歩 △３四歩\n棋戦：読まない\n";
        assert_eq!(
            pairs(&kif_fields(text)),
            vec![("先手", "甲"), ("後手", "乙")]
        );
    }

    #[test]
    fn kif_accepts_a_half_width_colon_and_skips_comment_lines() {
        let text = "# KIF形式棋譜ファイル\n棋戦:順位戦\n先手：甲\n";
        assert_eq!(
            pairs(&kif_fields(text)),
            vec![("棋戦", "順位戦"), ("先手", "甲")]
        );
    }

    #[test]
    fn csa_maps_names_and_dollar_fields_to_kif_keys() {
        let text = "V2.2\nN+甲\nN-乙\n$EVENT:順位戦\n$START_TIME:2024/01/01 10:00:00\n$OPENING:矢倉\n$X_OTHER:そのまま\nPI\n+\n+7776FU,T1\n$EVENT:読まない\n";
        assert_eq!(
            pairs(&csa_fields(text)),
            vec![
                ("先手", "甲"),
                ("後手", "乙"),
                ("棋戦", "順位戦"),
                ("開始日時", "2024/01/01 10:00:00"),
                ("戦型", "矢倉"),
                ("X_OTHER", "そのまま"),
            ]
        );
    }

    #[test]
    fn jkf_reads_string_fields_of_the_header() {
        let text = r#"{"header":{"先手":"甲","後手":"乙","手数":3},"moves":[{}]}"#;
        let fields = jkf_fields(text).expect("読める");
        assert_eq!(pairs(&fields), vec![("先手", "甲"), ("後手", "乙")]);
    }

    /// 保存で書いたタグの欄（`tags`）を、棋譜検索が読む。本文は保存の往復の fixture と同じものを使う。
    ///
    /// 棋譜検索がタグに当てるのは、ここが `tags` を返すときだけ
    /// （`docs/spec/features/kifu-metadata.md` の AC-M37）
    #[test]
    fn the_tags_that_saving_writes_are_read_for_the_search() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/kifu_tags_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let tags = fixture["jkf"]["header"]["tags"]
            .as_str()
            .expect("jkf の tags が無い");
        let body = |ext: &str| {
            fixture["files"][ext]
                .as_array()
                .expect("files の値が配列でない")
                .iter()
                .map(|line| line.as_str().expect("行が文字列でない"))
                .collect::<Vec<_>>()
                .join("\n")
        };

        for (ext, fields) in [
            ("kif", kif_fields(&body("kif"))),
            ("ki2", kif_fields(&body("ki2"))),
            (
                "jkf",
                jkf_fields(&fixture["jkf"].to_string()).expect("jkf が読める"),
            ),
        ] {
            assert!(
                pairs(&fields).contains(&("tags", tags)),
                "{ext}: 棋譜検索に tags が渡らない: {fields:?}"
            );
        }
    }

    #[test]
    fn a_broken_jkf_is_a_failure_not_an_empty_header() {
        assert!(jkf_fields("{not json").is_err());
    }

    /// 読めなかった棋譜も1件として返す。落とすと「当たらない」と「読めなかった」を言い分けられない
    #[test]
    fn an_undecodable_file_comes_back_as_failed_with_its_path() {
        let dir = temp_dir("headers-undecodable");
        let path = dir.join("壊れた.kif");
        // UTF-8 にも Shift_JIS にもならず、BOM も無い並び。UTF-16 は奇数長で落ちる
        fs::write(&path, [0x82, 0xff, 0xfe, 0x80, 0x81]).expect("書ける");
        match read_headers(&path) {
            HeaderRead::Failed { path: p, error } => {
                assert_eq!(p, path.to_string_lossy());
                assert_eq!(error.path.as_deref(), Some(p.as_str()));
            }
            other => panic!("失敗として返るはず: {other:?}"),
        }
    }

    #[test]
    fn a_shift_jis_kif_reads_like_the_board_does() {
        let dir = temp_dir("headers-sjis");
        let path = dir.join("sjis.kif");
        let (bytes, _, _) = encoding_rs::SHIFT_JIS.encode("先手：甲\n後手：乙\n手数----\n");
        fs::write(&path, &bytes).expect("書ける");
        match read_headers(&path) {
            HeaderRead::Read { fields, .. } => {
                assert_eq!(pairs(&fields), vec![("先手", "甲"), ("後手", "乙")]);
            }
            other => panic!("読めるはず: {other:?}"),
        }
    }
}
