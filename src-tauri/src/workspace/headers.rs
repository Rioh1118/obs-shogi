//! 棋譜のヘッダ（対局者・棋戦・対局日など）だけを読む。
//!
//! 棋譜検索が、名前で引けない棋譜を欄で引くために使う。**索引は作らない。**
//! 開くたびにその場で stat し、前に読んだときから変わった棋譜だけを読む。結果は webview がメモリに持つ
//! （`docs/spec/screens/file-search.md` の「読み込み」）。
//!
//! 指し手は読まない。読むのはヘッダの終わり（最初の指し手か `手数` の行）まで。
//! 欄の名前は KIF の綴り（`先手`・`後手`・`棋戦`・`開始日時`・`戦型`…）に揃える。
//! CSA と JKF の欄もこの綴りへ写すので、受け手は形式を見ずに済む。

use std::fs::{self, Metadata};
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::lowercase_extension;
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
    /// 読めた。`fields` はファイルに書いてある順で、同じ欄が2度出たら両方を残す。
    /// `stamp` は読む前に取った [`stamp_of`]。次に読むとき送り返すと、変わっていなければ `Unchanged` が返る
    Read {
        path: String,
        fields: Vec<(String, String)>,
        stamp: Option<String>,
    },
    /// 送られた stat の値が今の stat の値と同じなので、読んでいない。前に読んだ欄がそのまま使える
    Unchanged {
        path: String,
    },
    Failed {
        path: String,
        error: FsError,
    },
}

/// stat の値を返さない、更新されてからの時間。この間に同じ時刻のまま書き換えられると、stat の値では見分けられない。
///
/// FAT の更新時刻は2秒刻みなので、それより長く取る。
pub const RACY_WINDOW: Duration = Duration::from_secs(3);

/// 棋譜の中身が前に読んだときから変わったかを見分ける stat の値。`now` は読み始めた時刻。
///
/// 更新時刻・バイト数に加えて、Unix は inode の変更時刻と inode 番号を入れる。変更時刻は
/// 書き込みと置き換えのたびに OS が進め、更新時刻と違って利用者が戻せない（POSIX の sys/stat.h の
/// st_ctim）。Windows は、Rust の `std::os::windows::fs::MetadataExt` が変更時刻を出さないので、作成時刻を入れる。Windows では、更新時刻を
/// 戻しバイト数を変えずに書き換えた棋譜を見分けられない。
///
/// 更新時刻か（Unix は）変更時刻から [`RACY_WINDOW`] が経っていない棋譜と、どちらかが `now` より先の
/// 棋譜には `None` を返す。`None` の棋譜は次も読む。変更時刻が1秒刻みのファイルシステム（HFS+）では、
/// 更新時刻を保ったまま同じ秒の中で書き換えられると、変更時刻も同じになるため。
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

#[cfg(unix)]
fn platform_stamp(meta: &Metadata) -> String {
    use std::os::unix::fs::MetadataExt;
    format!("{}.{}:{}", meta.ctime(), meta.ctime_nsec(), meta.ino())
}

/// inode の変更時刻。1970年より前なら `UNIX_EPOCH` とみなす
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

#[cfg(windows)]
fn platform_stamp(meta: &Metadata) -> String {
    use std::os::windows::fs::MetadataExt;
    meta.creation_time().to_string()
}

/// `path` の棋譜を読み、ヘッダの欄を返す。`stamp` は読む前に取った [`stamp_of`] で、読めたら添える。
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
    let bytes = fs::read(path).map_err(FsError::from)?;
    // 画面で開くときと同じ復号を通す（`workspace::record` の `read_text_portable`）。
    // 別の復号にすると、棋譜検索に出る名前と、開いた盤に出る名前が食い違う
    let Some(decoded) = oxshogi::decode_record_bytes(&bytes) else {
        return Err(FsError::new(
            FsErrorCode::KifuParseFailed,
            "no candidate encoding decodes this file without errors",
        ));
    };
    let text = decoded.text.as_str();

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

    /// 作業フォルダに置かれた JKF は外から来うる。`$serde_json::private::RawValue` の鍵で入れ子を重ねた本文は、
    /// serde_json 1.0.157 より前では入れ子の上限を素通りしてスタックを溢れさせ、アプリごと落とした
    /// （RUSTSEC-2026-0650。本文の組み方はその advisory の例のまま）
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
        match read_headers(&path, None) {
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
        match read_headers(&path, None) {
            HeaderRead::Read { fields, .. } => {
                assert_eq!(pairs(&fields), vec![("先手", "甲"), ("後手", "乙")]);
            }
            other => panic!("読めるはず: {other:?}"),
        }
    }
}
