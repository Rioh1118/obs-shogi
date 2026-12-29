//! 棋譜の情報（対局者、棋戦、対局日など）の読み取り。形式ごとの記載の違いと、
//! 変更されたかどうかの判定に使用する値を隠蔽する。
//!
//! 項目の名前は、CSA の場合も KIF の表記（`先手`、`棋戦`、`開始日時` など）に変換する。

use std::fs::Metadata;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::kifu::file::read_text;
use crate::kifu::format::KifuFormat;
use ::fs::error::{FsError, FsErrorCode};

/// 1つの棋譜の、棋譜の情報を読み取った結果。
#[derive(Serialize, Debug, Clone, ts_rs::TS)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum HeaderRead {
    /// 読み取りに成功した。`fields` は項目の名前と値の組で、ファイルに記載された順に並ぶ。
    /// 同じ名前の項目が複数ある場合は、全部を含む。`stamp` は [`stamp_of`] の値である
    Read {
        path: String,
        fields: Vec<(String, String)>,
        stamp: Option<String>,
    },
    /// `stamp` が前回の値と一致したので、ファイルを読み取っていない。前回の `fields` を使用できる
    Unchanged {
        path: String,
    },
    Failed {
        path: String,
        error: FsError,
    },
}

/// 変更された直後の棋譜に、[`stamp_of`] が値を返さない時間。
///
/// 更新時刻の単位より短い間隔の変更は、時刻では区別できない。
/// 更新時刻の単位が最も長いのは FAT の2秒なので、2秒より長くする。
pub const RACY_WINDOW: Duration = Duration::from_secs(3);

/// 棋譜の内容が前回の読み取りから変更されたかどうかを判定する値を返す。同じ値の場合は、変更されていない。
///
/// `now` は、読み取りを開始した時刻である。変更されてから [`RACY_WINDOW`] が経過していない場合と、
/// 時刻が `now` より後の場合は `None` を返す。`None` の棋譜は、次回も読み取る。
///
/// Windows では、バイト数を変更しないで内容を変更して、更新時刻を元の値に戻した棋譜を検出できない。
pub fn stamp_of(meta: &Metadata, now: SystemTime) -> Option<String> {
    let modified = meta.modified().ok()?;
    if now.duration_since(modified).ok()? < RACY_WINDOW {
        return None;
    }
    if let Some(changed) = changed_at(meta) {
        if now.duration_since(changed).ok()? < RACY_WINDOW {
            return None;
        }
    }
    let modified_ns = modified.duration_since(UNIX_EPOCH).ok()?.as_nanos();
    Some(format!(
        "{modified_ns}:{}:{}",
        platform_stamp(meta),
        meta.len()
    ))
}

// POSIX の `st_ctim`（`sys/stat.h`）は、内容、属性、名前の変更で更新される。
// 利用者が任意の値を設定する API はない。HFS+ では、単位が1秒である。
#[cfg(unix)]
fn platform_stamp(meta: &Metadata) -> String {
    use std::os::unix::fs::MetadataExt;
    format!("{}.{}:{}", meta.ctime(), meta.ctime_nsec(), meta.ino())
}

#[cfg(unix)]
fn changed_at(meta: &Metadata) -> Option<SystemTime> {
    use std::os::unix::fs::MetadataExt;
    let secs = u64::try_from(meta.ctime()).unwrap_or(0);
    let nanos = u32::try_from(meta.ctime_nsec()).unwrap_or(0);
    Some(UNIX_EPOCH + Duration::new(secs, nanos))
}

#[cfg(windows)]
fn changed_at(_meta: &Metadata) -> Option<SystemTime> {
    None
}

// Windows の変更時刻を返す `std::os::windows::fs::MetadataExt::change_time` は、
// Rust 1.100 では unstable である（`windows_change_time`）。
#[cfg(windows)]
fn platform_stamp(meta: &Metadata) -> String {
    use std::os::windows::fs::MetadataExt;
    meta.creation_time().to_string()
}

/// `path` の棋譜の情報を読み取る。失敗した場合も [`HeaderRead::Failed`] の値を返す。
///
/// `stamp` は、ファイルを読み取る前に取得した [`stamp_of`] の値である。読み取りに成功した場合に、結果に含める。
pub fn read_headers(path: &Path, stamp: Option<String>) -> HeaderRead {
    let shown = path.to_string_lossy().to_string();
    match read_fields(path) {
        Ok(fields) => HeaderRead::Read {
            path: shown,
            fields,
            stamp,
        },
        Err(error) => HeaderRead::Failed {
            path: shown.clone(),
            error: error.with_path(shown),
        },
    }
}

fn read_fields(path: &Path) -> Result<Vec<(String, String)>, FsError> {
    let text = read_text(path)?;
    Ok(match KifuFormat::of_path(path) {
        Some(KifuFormat::Csa) => csa_fields(&text),
        Some(KifuFormat::Jkf) => jkf_fields(&text)?,
        _ => kif_fields(&text),
    })
}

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

// KIF の手数は ASCII の数字で、局面図の筋の数字は全角である。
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

fn csa_fields(text: &str) -> Vec<(String, String)> {
    let mut fields = Vec::new();
    // CSA の形式では、`,` で区切ると、1行に複数の文を記載できる。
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
    use std::fs;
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

    #[test]
    fn a_jkf_nested_past_the_depth_limit_is_an_error_not_a_crash() {
        let mut nested = "1".to_owned();
        for _ in 0..400 {
            let text = format!("{}{nested}{}", "[".repeat(120), "]".repeat(120))
                .replace('\\', "\\u005c")
                .replace('"', "\\u0022");
            nested = format!(r#"{{"$serde_json::private::RawValue":"{text}"}}"#);
        }
        assert!(jkf_fields(&nested).is_err());
    }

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

    #[test]
    fn an_undecodable_file_comes_back_as_failed_with_its_path() {
        let dir = temp_dir("headers-undecodable");
        let path = dir.join("壊れた.kif");
        fs::write(&path, [0x82, 0xff, 0xfe, 0x80, 0x81]).expect("書ける");
        match read_headers(&path, None) {
            HeaderRead::Failed { path: p, error } => {
                assert_eq!(p, path.to_string_lossy());
                assert_eq!(error.path.as_deref(), Some(p.as_str()));
            }
            other => panic!("失敗として返るはず: {other:?}"),
        }
    }

    #[test]
    fn the_extension_decides_how_the_fields_are_read() {
        let dir = temp_dir("headers-extension");
        for (name, text) in [
            ("a.kif", "先手：甲\n"),
            ("a.KI2", "先手：甲\n"),
            ("a.CSA", "N+甲\n"),
            ("a.jkf", r#"{"header":{"先手":"甲"}}"#),
        ] {
            let path = dir.join(name);
            fs::write(&path, text).expect("書ける");
            match read_headers(&path, None) {
                HeaderRead::Read { fields, .. } => {
                    assert_eq!(pairs(&fields), vec![("先手", "甲")], "{name}");
                }
                other => panic!("{name}: 読めるはず: {other:?}"),
            }
        }
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_shift_jis_kif_reads_like_the_board_does() {
        let dir = temp_dir("headers-sjis");
        let path = dir.join("sjis.kif");
        let (bytes, _, _) = encoding_rs::SHIFT_JIS.encode("先手：甲\n後手：乙\n手数----\n");
        fs::write(&path, &bytes).expect("書ける");
        match read_headers(&path, None) {
            HeaderRead::Read { fields, .. } => {
                assert_eq!(pairs(&fields), vec![("先手", "甲"), ("後手", "乙")]);
            }
            other => panic!("読めるはず: {other:?}"),
        }
    }
}
