//! キーの割り当てのファイル（`keybindings.json`）を読む。
//!
//! 形と読み方の正本は `docs/spec/features/keybindings.md` の「ファイル」、判定表は
//! `docs/state-transitions/keybindings-file.md`。ここが決めるのは読んだ結果（5つのうち1つ）だけで、
//! 件の中身（操作の名前、キーの書き方、重なり）は見ない。それはキーの書き方とレジストリを持つ
//! 画面の側（`src/entities/keybinding/lib/resolveKeybindings.ts`）が読む。
//!
//! **壊れたファイルを動かさない。** 利用者が手で書くファイルなので、退避すると直しかけの中身が
//! 見えなくなる（プリセットのファイルと違う。仕様の判断 K18）。読めなければ結果を返すだけで、何も書かない。

use serde::Serialize;
use serde_json::Value;
use std::{fs, io, path::Path};
use tauri::{AppHandle, Manager};

/// 置き場。`app_config_dir` の下
const KEYBINDINGS_FILE: &str = "keybindings.json";

/// 形が違うと読んだ理由。当たった最初の1つ
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ShapeProblem {
    /// 根がオブジェクトでない
    NotAnObject,
    /// `keybindings` が配列でない
    KeybindingsNotAnArray,
    /// `version` が1以上の整数でない
    VersionNotAPositiveInteger,
}

/// 読んだ結果。仕様の「読む」の表の5つ
#[derive(Debug, Serialize, PartialEq)]
#[serde(
    tag = "stage",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum KeybindingsFile {
    /// ファイルが無い
    Missing,
    /// 読めた。件は読んだままの値で返す（件ごとの判定は画面の側）
    Read {
        /// `version`。無ければ 1。64ビットを超える数は `u64::MAX`
        version: u64,
        entries: Vec<Value>,
    },
    /// JSON として読めない。行と文字目は1から数える
    InvalidJson { line: usize, column: usize },
    /// JSON としては読めるが、形が違う
    WrongShape { problem: ShapeProblem },
    /// 読めない（権限など）。`reason` は利用者の言葉ではないので、画面はログへ回す
    Unreadable { reason: String },
}

/// 置き場を引いて [`load_from`]
pub fn load(app: &AppHandle) -> Result<KeybindingsFile, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(load_from(&dir))
}

/// `dir` の `keybindings.json` を読む。**何も書かない**（無くても作らない。仕様の AC-K25）
pub fn load_from(dir: &Path) -> KeybindingsFile {
    match fs::read(dir.join(KEYBINDINGS_FILE)) {
        Ok(bytes) => parse(&bytes),
        Err(e) if e.kind() == io::ErrorKind::NotFound => KeybindingsFile::Missing,
        Err(e) => KeybindingsFile::Unreadable {
            reason: e.to_string(),
        },
    }
}

/// 中身を読んだ結果に分ける。先頭の UTF-8 の BOM は読み飛ばし、空白だけのファイルは件の無い「読めた」にする
fn parse(bytes: &[u8]) -> KeybindingsFile {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    if bytes.iter().all(u8::is_ascii_whitespace) {
        return KeybindingsFile::Read {
            version: 1,
            entries: Vec::new(),
        };
    }
    let top = match serde_json::from_slice::<Value>(bytes) {
        Ok(Value::Object(top)) => top,
        Ok(_) => return wrong_shape(ShapeProblem::NotAnObject),
        Err(e) => {
            return KeybindingsFile::InvalidJson {
                line: e.line(),
                column: char_column(bytes, e.line(), e.column()),
            }
        }
    };
    let version = match top.get("version") {
        None => 1,
        Some(value) => match positive_integer(value) {
            Some(version) => version,
            None => return wrong_shape(ShapeProblem::VersionNotAPositiveInteger),
        },
    };
    let entries = match top.get("keybindings") {
        None => Vec::new(),
        Some(Value::Array(entries)) => entries.clone(),
        Some(_) => return wrong_shape(ShapeProblem::KeybindingsNotAnArray),
    };
    KeybindingsFile::Read { version, entries }
}

fn wrong_shape(problem: ShapeProblem) -> KeybindingsFile {
    KeybindingsFile::WrongShape { problem }
}

/// 1以上の整数。手で書いた `1.0` も整数として読む。64ビットを超える整数は `u64::MAX`（新しい版として読む）
fn positive_integer(value: &Value) -> Option<u64> {
    let Value::Number(number) = value else {
        return None;
    };
    if let Some(version) = number.as_u64() {
        return (version >= 1).then_some(version);
    }
    let float = number.as_f64()?;
    // 整数で 64ビットを超える値は丸めて最大にする。`as` は飽和する
    (float >= 1.0 && float.fract() == 0.0).then_some(float as u64)
}

/// serde_json の文字目（行の頭からのバイト数）を、文字の数に直す。利用者は日本語のコメントの無い
/// JSON を書くことが多いが、`command` の値に日本語を書けば、バイト数では指す所がずれる。0 は 1 に寄せる
fn char_column(bytes: &[u8], line: usize, byte_column: usize) -> usize {
    let line_bytes = bytes.split(|b| *b == b'\n').nth(line.saturating_sub(1));
    let chars = line_bytes.map_or(byte_column, |line_bytes| {
        let end = byte_column.min(line_bytes.len());
        String::from_utf8_lossy(&line_bytes[..end]).chars().count()
    });
    chars.max(1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    fn dir(tag: &str) -> PathBuf {
        test_support::dir::temp_dir(tag)
    }

    fn load_text(tag: &str, text: &str) -> KeybindingsFile {
        let dir = dir(tag);
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        load_from(&dir)
    }

    /// AC-K25: 無ければ「無い」で、ファイルを作らない
    #[test]
    fn a_missing_file_is_reported_and_not_created() {
        let dir = dir("keybindings-missing");
        assert_eq!(load_from(&dir), KeybindingsFile::Missing);
        assert!(!dir.join(KEYBINDINGS_FILE).exists());
    }

    /// 仕様の例の2件を、読んだままの値で返す
    #[test]
    fn the_entries_come_back_as_written() {
        let text = r#"{
  "version": 1,
  "keybindings": [
    { "command": "fileSearch.open", "key": "space f f" },
    { "command": "-fileSearch.open", "key": "shift shift", "when": "x" }
  ]
}"#;
        assert_eq!(
            load_text("keybindings-read", text),
            KeybindingsFile::Read {
                version: 1,
                entries: vec![
                    json!({ "command": "fileSearch.open", "key": "space f f" }),
                    json!({ "command": "-fileSearch.open", "key": "shift shift", "when": "x" }),
                ],
            }
        );
    }

    /// 空のファイル、`version` と `keybindings` の無いファイルは、件の無い版1として読む
    #[test]
    fn empty_and_bare_files_are_read_as_version_one_with_no_entries() {
        let empty = KeybindingsFile::Read {
            version: 1,
            entries: Vec::new(),
        };
        assert_eq!(load_text("keybindings-empty", ""), empty);
        assert_eq!(load_text("keybindings-blank", " \n\t\n"), empty);
        assert_eq!(load_text("keybindings-bare", "{}"), empty);
        assert_eq!(load_text("keybindings-bom", "\u{FEFF}{}"), empty);
    }

    /// AC-K28: JSON として読めなければ、何行目の何文字目かを返し、ファイルは変えない
    #[test]
    fn invalid_json_reports_the_line_and_column_and_leaves_the_file() {
        let text = "{\n  \"keybindings\": [\n    { \"command\": \"x\" \"key\": \"y\" }\n  ]\n}";
        let dir = dir("keybindings-invalid");
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();

        assert_eq!(
            load_from(&dir),
            KeybindingsFile::InvalidJson {
                line: 3,
                column: 22
            }
        );
        assert_eq!(
            fs::read_to_string(dir.join(KEYBINDINGS_FILE)).unwrap(),
            text
        );
    }

    /// 文字目はバイトでなく文字で数える（日本語の値の後ろで読めなくなったとき）
    #[test]
    fn the_column_counts_characters_not_bytes() {
        // `"前の手"` の後ろに `,` が無く、次の `"` で読めなくなる。文字で 20、バイトで 26
        let text = "{ \"command\": \"前の手\" \"key\": 1 }";
        assert_eq!(
            load_text("keybindings-column", text),
            KeybindingsFile::InvalidJson {
                line: 1,
                column: 20
            }
        );
    }

    #[test]
    fn the_shape_problems_are_told_apart() {
        let cases = [
            ("[]", ShapeProblem::NotAnObject),
            ("\"x\"", ShapeProblem::NotAnObject),
            (
                r#"{ "keybindings": {} }"#,
                ShapeProblem::KeybindingsNotAnArray,
            ),
            (
                r#"{ "keybindings": null }"#,
                ShapeProblem::KeybindingsNotAnArray,
            ),
            (
                r#"{ "version": 0, "keybindings": [] }"#,
                ShapeProblem::VersionNotAPositiveInteger,
            ),
            (
                r#"{ "version": 1.5 }"#,
                ShapeProblem::VersionNotAPositiveInteger,
            ),
            (
                r#"{ "version": "1" }"#,
                ShapeProblem::VersionNotAPositiveInteger,
            ),
            (
                r#"{ "version": -1 }"#,
                ShapeProblem::VersionNotAPositiveInteger,
            ),
        ];
        for (text, problem) in cases {
            assert_eq!(
                load_text("keybindings-shape", text),
                KeybindingsFile::WrongShape { problem },
                "{text}"
            );
        }
    }

    /// AC-K31: 新しい版も「読めた」で返す。版を見て書かないのは画面の側（書く関数はこの刻みに無い）
    #[test]
    fn a_newer_version_is_read_with_its_number() {
        let read = |text: &str| match load_text("keybindings-newer", text) {
            KeybindingsFile::Read { version, .. } => version,
            other => panic!("読めていない: {other:?}"),
        };
        assert_eq!(read(r#"{ "version": 2, "keybindings": [] }"#), 2);
        assert_eq!(read(r#"{ "version": 1.0 }"#), 1);
        assert_eq!(read(r#"{ "version": 1e30 }"#), u64::MAX);
    }

    /// AC-K53: 読めなければ（ここではファイルの名前にフォルダを置く）、無いとは言わない
    #[test]
    fn an_unreadable_file_is_not_treated_as_missing() {
        let dir = dir("keybindings-unreadable");
        fs::create_dir(dir.join(KEYBINDINGS_FILE)).unwrap();
        assert!(matches!(
            load_from(&dir),
            KeybindingsFile::Unreadable { .. }
        ));
    }

    /// 線に出る形。TS の `KeybindingsFileRead`（`src/entities/keybinding/api/keybindingsFile.ts`）と揃える
    #[test]
    fn every_stage_goes_on_the_wire_in_camel_case() {
        let wire = |file: KeybindingsFile| serde_json::to_value(file).unwrap();
        assert_eq!(
            wire(KeybindingsFile::Missing),
            json!({ "stage": "missing" })
        );
        assert_eq!(
            wire(KeybindingsFile::Read {
                version: 1,
                entries: vec![]
            }),
            json!({ "stage": "read", "version": 1, "entries": [] })
        );
        assert_eq!(
            wire(KeybindingsFile::InvalidJson {
                line: 7,
                column: 12
            }),
            json!({ "stage": "invalidJson", "line": 7, "column": 12 })
        );
        assert_eq!(
            wire(KeybindingsFile::Unreadable { reason: "x".into() }),
            json!({ "stage": "unreadable", "reason": "x" })
        );
        for (problem, name) in [
            (ShapeProblem::NotAnObject, "notAnObject"),
            (ShapeProblem::KeybindingsNotAnArray, "keybindingsNotAnArray"),
            (
                ShapeProblem::VersionNotAPositiveInteger,
                "versionNotAPositiveInteger",
            ),
        ] {
            assert_eq!(
                wire(KeybindingsFile::WrongShape { problem }),
                json!({ "stage": "wrongShape", "problem": name })
            );
        }
    }
}
