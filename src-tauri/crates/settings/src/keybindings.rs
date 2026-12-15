//! キーの割り当てのファイル（`keybindings.json`）を読み書きし、その場所を OS のファイルの一覧で開く。
//!
//! 形と読み方の正本は `docs/spec/features/keybindings.md` の「ファイル」、判定表は
//! `docs/state-transitions/keybindings-file.md`。ここが決めるのは読んだ結果（5つのうち1つ）だけで、
//! 件の中身（操作の名前、キーの書き方、重なり）は見ない。それはキーの書き方とレジストリを持つ
//! 画面の側（`src/entities/keybinding/lib/resolveKeybindings.ts`）が読む。
//!
//! **壊れたファイルを動かさない。** 利用者が手で書くファイルなので、退避すると直しかけの中身が
//! 見えなくなる（プリセットのファイルと違う。仕様の判断 K18）。読めなければ結果を返すだけで、何も書かない。
//!
//! 書くのは [`save_to`] だけで、どの件を消し何を足すかは画面の側が決めて渡す。ここは書く直前に読み直し、
//! 画面が見た件と同じときだけ書く（仕様の「ファイル」の「書く」）。
//!
//! 「ファイルの場所を開く」は [`open_location`]。ファイルは作らず、開く先の設定のフォルダが無ければそれだけを作る。

use ::fs::write::atomic_write;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    fs, io,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};

/// 置き場。`app_config_dir` の下
const KEYBINDINGS_FILE: &str = "keybindings.json";

/// 形が違うと読んだ理由。当たった最初の1つ
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ShapeProblem {
    /// 最上位の値がオブジェクトでない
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
    Ok(load_from(&config_dir(app)?))
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// `dir` の `keybindings.json` を読む。**何も書かない**（無くても作らない。仕様の AC-K25）
pub fn load_from(dir: &Path) -> KeybindingsFile {
    read_from(dir).file
}

/// 読んだ結果と、読めたときの最上位のオブジェクト（書くときに、知らない欄を順のまま残すため）
struct Reading {
    file: KeybindingsFile,
    top: Option<Map<String, Value>>,
}

fn read_from(dir: &Path) -> Reading {
    match fs::read(dir.join(KEYBINDINGS_FILE)) {
        Ok(bytes) => parse(&bytes),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Reading {
            file: KeybindingsFile::Missing,
            top: None,
        },
        Err(e) => Reading {
            file: KeybindingsFile::Unreadable {
                reason: e.to_string(),
            },
            top: None,
        },
    }
}

/// 中身を読んだ結果に分ける。先頭の UTF-8 の BOM は読み飛ばし、空白だけのファイルは件の無い「読めた」にする
fn parse(bytes: &[u8]) -> Reading {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    if bytes.iter().all(u8::is_ascii_whitespace) {
        return Reading {
            file: KeybindingsFile::Read {
                version: 1,
                entries: Vec::new(),
            },
            // 書くときは、無いファイルから作るときと同じく `version` 1 を入れる
            top: Some(Map::from_iter([("version".into(), Value::from(1))])),
        };
    }
    let unread = |file| Reading { file, top: None };
    let top = match serde_json::from_slice::<Value>(bytes) {
        Ok(Value::Object(top)) => top,
        Ok(_) => return unread(wrong_shape(ShapeProblem::NotAnObject)),
        Err(e) => {
            return unread(KeybindingsFile::InvalidJson {
                line: e.line(),
                column: char_column(bytes, e.line(), e.column()),
            })
        }
    };
    let version = match top.get("version") {
        None => 1,
        Some(value) => match positive_integer(value) {
            Some(version) => version,
            None => return unread(wrong_shape(ShapeProblem::VersionNotAPositiveInteger)),
        },
    };
    let entries = match top.get("keybindings") {
        None => Vec::new(),
        Some(Value::Array(entries)) => entries.clone(),
        Some(_) => return unread(wrong_shape(ShapeProblem::KeybindingsNotAnArray)),
    };
    Reading {
        file: KeybindingsFile::Read { version, entries },
        top: Some(top),
    }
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

/// 画面が決めた書き換え。`expected` は画面が計画に使った件（無いファイルなら `None`）、
/// `remove` はその件の中の番号（0 から）、`append` は末尾に足す件
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeybindingsEdit {
    pub expected: Option<Vec<Value>>,
    pub remove: Vec<usize>,
    pub append: Vec<Value>,
}

/// 書いた結果。どれも、その時点で読んだファイルを持って返す（画面はそれを置く）
#[derive(Debug, Serialize, PartialEq)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SaveOutcome {
    /// 書いた。`file` は書いた後に読み直したもの
    Saved { file: KeybindingsFile },
    /// 画面が見た後に、外で書き換えられていた。何も書いていない。`file` に計画をやり直す
    Conflict { file: KeybindingsFile },
    /// 編集を止める状態（読めない・JSON として読めない・形が違う・新しい版）。何も書いていない
    Blocked { file: KeybindingsFile },
}

/// 置き場を引いて [`save_to`]
pub fn save(app: &AppHandle, edit: &KeybindingsEdit) -> Result<SaveOutcome, String> {
    save_to(&config_dir(app)?, edit).map_err(|e| e.to_string())
}

/// 「ファイルの場所を開く」で OS のファイルの一覧に出すもの（仕様の AC-K51）
#[derive(Debug, PartialEq, Eq)]
enum Location {
    /// `keybindings.json` がある。親のフォルダを開いて、それを選ぶ
    File(PathBuf),
    /// 無い。設定のフォルダそのものを開く
    Folder(PathBuf),
}

/// `dir` の `keybindings.json` があればそれ、無ければ `dir`。
///
/// 無いパスは選んで見せられない（opener の `reveal_item_in_dir` は先に `canonicalize` を通す）ので、
/// フォルダを開く側へ回す。フォルダも無ければ作る。開く先が無いと OS が断るため。ファイルは作らない（AC-K25）
fn location_in(dir: &Path) -> io::Result<Location> {
    let file = dir.join(KEYBINDINGS_FILE);
    if file.is_file() {
        return Ok(Location::File(file));
    }
    fs::create_dir_all(dir)?;
    Ok(Location::Folder(dir.to_path_buf()))
}

/// 置き場を引いて [`location_in`] の場所を OS のファイルの一覧で開く
pub fn open_location(app: &AppHandle) -> Result<(), String> {
    match location_in(&config_dir(app)?).map_err(|e| e.to_string())? {
        Location::File(file) => tauri_plugin_opener::reveal_item_in_dir(file),
        Location::Folder(dir) => tauri_plugin_opener::open_path(dir, None::<&str>),
    }
    .map_err(|e| e.to_string())
}

/// 読み直して、件が `edit.expected` と同じときだけ、書き換えを当てて書く。
///
/// 最上位の知らない欄、件の中の知らない欄、件の順は読んだまま残す（`serde_json` の feature の preserve_order）。
/// 字下げは空白2つで書き直す。無ければ `version` 1 で作る。一時ファイルに書いてから置き換える。
/// 書けなければ `Err`（ファイルは前のまま）
pub fn save_to(dir: &Path, edit: &KeybindingsEdit) -> io::Result<SaveOutcome> {
    let Reading { file, top } = read_from(dir);
    let (mut top, mut entries) = match (&file, top) {
        (KeybindingsFile::Missing, _) => {
            if edit.expected.is_some() {
                return Ok(SaveOutcome::Conflict { file });
            }
            let mut top = Map::new();
            top.insert("version".into(), Value::from(1));
            (top, Vec::new())
        }
        (KeybindingsFile::Read { version, entries }, Some(top)) if *version <= 1 => {
            if !edit
                .expected
                .as_ref()
                .is_some_and(|seen| same_as_seen(seen, entries))
            {
                return Ok(SaveOutcome::Conflict { file });
            }
            (top, entries.clone())
        }
        _ => return Ok(SaveOutcome::Blocked { file }),
    };
    if edit.remove.iter().any(|&i| i >= entries.len()) {
        return Ok(SaveOutcome::Conflict { file });
    }
    let mut index = 0;
    entries.retain(|_| {
        let keep = !edit.remove.contains(&index);
        index += 1;
        keep
    });
    entries.extend(edit.append.iter().cloned());
    // 欄があればその位置のまま置き換わり、無ければ末尾に足される
    top.insert("keybindings".into(), Value::Array(entries));

    let mut text = serde_json::to_string_pretty(&Value::Object(top))?;
    text.push('\n');
    atomic_write(&dir.join(KEYBINDINGS_FILE), text.as_bytes())?;
    Ok(SaveOutcome::Saved {
        file: load_from(dir),
    })
}

/// 画面が見た件（`seen`）が、いまの件と同じか。画面は件を JavaScript の値として持つので、数は64ビットの
/// 浮動小数点数に丸まって戻る（`1.0` は `1`、2^53 を超える整数は近い値）。数はその丸めた値で比べる。
/// そろえないと、そうした数を持つ件があるだけで毎回 `Conflict` になり、二度と書けない。
/// 書くのは読み直した件なので、ファイルの数の書き方は変わらない
fn same_as_seen(seen: &[Value], entries: &[Value]) -> bool {
    fn same(seen: &Value, now: &Value) -> bool {
        match (seen, now) {
            (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
            (Value::Array(a), Value::Array(b)) => {
                a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
            }
            (Value::Object(a), Value::Object(b)) => {
                a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_some_and(|w| same(v, w)))
            }
            _ => seen == now,
        }
    }
    seen.len() == entries.len() && seen.iter().zip(entries).all(|(a, b)| same(a, b))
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

    /// AC-K51: ファイルが無ければ設定のフォルダを開き、ファイルは作らない
    #[test]
    fn without_the_file_the_location_is_the_folder() {
        let dir = dir("keybindings-location-missing");
        assert_eq!(location_in(&dir).unwrap(), Location::Folder(dir.clone()));
        assert!(!dir.join(KEYBINDINGS_FILE).exists());
    }

    /// 設定のフォルダも無ければ作る。開く先が無いと OS が断る
    #[test]
    fn a_missing_folder_is_made_to_open_it() {
        let dir = dir("keybindings-location-no-dir").join("config");
        assert_eq!(location_in(&dir).unwrap(), Location::Folder(dir.clone()));
        assert!(dir.is_dir());
        assert!(!dir.join(KEYBINDINGS_FILE).exists());
    }

    /// AC-K51: ファイルがあればそれを選ぶ
    #[test]
    fn with_the_file_the_location_is_the_file() {
        let dir = dir("keybindings-location-present");
        fs::write(dir.join(KEYBINDINGS_FILE), "{}").unwrap();
        assert_eq!(
            location_in(&dir).unwrap(),
            Location::File(dir.join(KEYBINDINGS_FILE))
        );
    }

    /// 同じ名前のフォルダは選んで見せるファイルではない。設定のフォルダを開く
    #[test]
    fn a_folder_named_like_the_file_is_not_the_file() {
        let dir = dir("keybindings-location-dir");
        fs::create_dir(dir.join(KEYBINDINGS_FILE)).unwrap();
        assert_eq!(location_in(&dir).unwrap(), Location::Folder(dir.clone()));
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

    /// AC-K31: 新しい版も「読めた」で返す。書かないのは [`save_to`]（`a_blocked_file_is_left_as_it_is`）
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

    fn edit(
        expected: Option<Vec<Value>>,
        remove: Vec<usize>,
        append: Vec<Value>,
    ) -> KeybindingsEdit {
        KeybindingsEdit {
            expected,
            remove,
            append,
        }
    }

    fn read_back(dir: &Path) -> String {
        fs::read_to_string(dir.join(KEYBINDINGS_FILE)).unwrap()
    }

    /// 無いファイルは、初めて書くときに `version` 1 で作る。字下げは空白2つで、末尾に改行
    #[test]
    fn the_first_save_creates_the_file() {
        let dir = dir("keybindings-save-create");
        let entry = json!({ "command": "kifu.next", "key": "mod+g" });
        let outcome = save_to(&dir, &edit(None, vec![], vec![entry.clone()])).unwrap();

        assert_eq!(
            read_back(&dir),
            "{\n  \"version\": 1,\n  \"keybindings\": [\n    {\n      \"command\": \"kifu.next\",\n      \"key\": \"mod+g\"\n    }\n  ]\n}\n"
        );
        assert_eq!(
            outcome,
            SaveOutcome::Saved {
                file: KeybindingsFile::Read {
                    version: 1,
                    entries: vec![entry]
                }
            }
        );
    }

    /// 仕様の判断 K28: 知らない欄・読めない件・件の書き方（`META+N`）を残し、欄の順も件の順も保つ。消すのは渡した番号だけ
    #[test]
    fn a_save_keeps_what_it_does_not_touch_in_order() {
        let text = r#"{"zeta":true,"keybindings":[{"key":"META+N","command":"kifu.create","when":"x"},{"command":"x.y","key":"spcae"},{"command":"kifu.next","key":"end"}],"version":1,"alpha":[1,2]}"#;
        let dir = dir("keybindings-save-keep");
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        let KeybindingsFile::Read { entries, .. } = load_from(&dir) else {
            panic!("読めていない");
        };

        let appended = json!({ "command": "-kifu.end", "key": "end" });
        save_to(&dir, &edit(Some(entries), vec![2], vec![appended])).unwrap();

        assert_eq!(
            read_back(&dir),
            r#"{
  "zeta": true,
  "keybindings": [
    {
      "key": "META+N",
      "command": "kifu.create",
      "when": "x"
    },
    {
      "command": "x.y",
      "key": "spcae"
    },
    {
      "command": "-kifu.end",
      "key": "end"
    }
  ],
  "version": 1,
  "alpha": [
    1,
    2
  ]
}
"#
        );
    }

    /// 画面は件を JavaScript の値で持つので、`1.0` は `1`、大きい整数は近い値になって戻る。それでも同じ件として書け、
    /// ファイルの数の書き方は変わらない
    #[test]
    fn numbers_seen_through_javascript_still_match() {
        let dir = dir("keybindings-save-numbers");
        let text = r#"{"version":1,"keybindings":[{"command":"x.y","key":"g","args":[1.0,1e2,12345678901234567890]}]}"#;
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        let seen = vec![
            json!({ "command": "x.y", "key": "g", "args": [1, 100, 12345678901234567000u64] }),
        ];
        let append = vec![json!({ "command": "kifu.next", "key": "h" })];

        let outcome = save_to(&dir, &edit(Some(seen), vec![], append)).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }));
        let written = read_back(&dir);
        assert!(
            written.contains("1.0,") && written.contains("12345678901234567890"),
            "{written}"
        );

        // 数が違えば、別の件として書かない
        let other = vec![
            json!({ "command": "x.y", "key": "g", "args": [2, 100, 12345678901234567000u64] }),
            json!({ "command": "kifu.next", "key": "h" }),
        ];
        let stale = save_to(&dir, &edit(Some(other), vec![], vec![])).unwrap();
        assert!(matches!(stale, SaveOutcome::Conflict { .. }));
    }

    /// 件の数が同じでも、中身が外で変わっていれば書かない（画面の消す番号が別の件に当たるのを防ぐ）
    #[test]
    fn a_save_against_changed_contents_writes_nothing() {
        let dir = dir("keybindings-save-changed");
        let text = r#"{"keybindings":[{"command":"kifu.next","key":"h","args":[1,2]}]}"#;
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        let seen_as = [
            json!({ "command": "kifu.next", "key": "g", "args": [1, 2] }),
            json!({ "command": "kifu.next", "key": "h", "args": [1, 2], "when": "x" }),
            json!({ "command": "kifu.next", "key": "h" }),
            json!({ "command": "kifu.next", "key": "h", "args": [1] }),
            json!({ "command": "kifu.next", "key": "h", "args": [1, 2, 3] }),
            json!({ "command": "kifu.next", "key": "h", "args": ["1", 2] }),
            json!({ "command": "kifu.next", "key": "h", "args": null }),
        ];
        for seen in seen_as {
            let outcome = save_to(&dir, &edit(Some(vec![seen.clone()]), vec![0], vec![])).unwrap();
            assert!(matches!(outcome, SaveOutcome::Conflict { .. }), "{seen}");
        }
        assert_eq!(read_back(&dir), text);
        // 欄の順だけが違うのは同じ件
        let reordered = json!({ "args": [1, 2], "key": "h", "command": "kifu.next" });
        let outcome = save_to(&dir, &edit(Some(vec![reordered]), vec![], vec![])).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }));
    }

    /// 空白だけのファイルに書くと、無いファイルから作るときと同じく `version` 1 が付く
    #[test]
    fn a_blank_file_gets_the_version_when_written() {
        let dir = dir("keybindings-save-blank");
        fs::write(dir.join(KEYBINDINGS_FILE), "  \n").unwrap();
        let entry = json!({ "command": "kifu.next", "key": "g" });
        save_to(&dir, &edit(Some(vec![]), vec![], vec![entry])).unwrap();
        assert!(read_back(&dir).starts_with("{\n  \"version\": 1,\n  \"keybindings\": ["));
    }

    /// `keybindings` の無いファイルは、最上位のオブジェクトの末尾に足す
    #[test]
    fn a_missing_keybindings_field_is_added_at_the_end() {
        let dir = dir("keybindings-save-bare");
        fs::write(dir.join(KEYBINDINGS_FILE), r#"{ "note": "x" }"#).unwrap();
        let entry = json!({ "command": "kifu.next", "key": "g" });
        save_to(&dir, &edit(Some(vec![]), vec![], vec![entry])).unwrap();
        assert!(read_back(&dir).starts_with("{\n  \"note\": \"x\",\n  \"keybindings\": ["));
    }

    /// 仕様の「書く前に読み直す」: 画面が見た件と違えば、書かずに読み直した結果を返す
    #[test]
    fn a_save_against_stale_entries_writes_nothing() {
        let dir = dir("keybindings-save-stale");
        let text = r#"{ "keybindings": [ { "command": "kifu.next", "key": "g" } ] }"#;
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        let append = vec![json!({ "command": "kifu.end", "key": "h" })];

        let stale = save_to(&dir, &edit(Some(vec![]), vec![], append.clone())).unwrap();
        assert!(matches!(
            stale,
            SaveOutcome::Conflict {
                file: KeybindingsFile::Read { .. }
            }
        ));
        // 画面は無いと思っていたが、ある
        let missing_seen = save_to(&dir, &edit(None, vec![], append.clone())).unwrap();
        assert!(matches!(missing_seen, SaveOutcome::Conflict { .. }));
        // 消す番号が件の外
        let entries = vec![json!({ "command": "kifu.next", "key": "g" })];
        let outside = save_to(&dir, &edit(Some(entries), vec![1], append.clone())).unwrap();
        assert!(matches!(outside, SaveOutcome::Conflict { .. }));
        assert_eq!(read_back(&dir), text);

        // 画面はあると思っていたが、消されていた
        let gone = test_support::dir::temp_dir("keybindings-save-gone");
        let seen = Some(vec![json!({ "command": "kifu.next", "key": "g" })]);
        assert_eq!(
            save_to(&gone, &edit(seen, vec![], append)).unwrap(),
            SaveOutcome::Conflict {
                file: KeybindingsFile::Missing
            }
        );
        assert!(!gone.join(KEYBINDINGS_FILE).exists());
    }

    /// 仕様の判断 K18: 編集を止める状態では書かない。ファイルはそのまま
    #[test]
    fn a_blocked_file_is_left_as_it_is() {
        for (tag, text) in [
            ("keybindings-save-invalid", "{ nope"),
            ("keybindings-save-shape", "[]"),
            (
                "keybindings-save-newer",
                r#"{ "version": 2, "keybindings": [] }"#,
            ),
        ] {
            let dir = dir(tag);
            fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
            let outcome = save_to(&dir, &edit(Some(vec![]), vec![], vec![json!({})])).unwrap();
            assert!(matches!(outcome, SaveOutcome::Blocked { .. }), "{text}");
            assert_eq!(read_back(&dir), text, "{text}");
        }
        let dir = dir("keybindings-save-unreadable");
        fs::create_dir(dir.join(KEYBINDINGS_FILE)).unwrap();
        let outcome = save_to(&dir, &edit(None, vec![], vec![])).unwrap();
        assert!(matches!(
            outcome,
            SaveOutcome::Blocked {
                file: KeybindingsFile::Unreadable { .. }
            }
        ));
    }

    /// 書けなければ失敗を返し、前の中身を残す（一時ファイルの場所にフォルダを置いて書けなくする）
    #[test]
    fn a_failed_write_leaves_the_old_file() {
        let dir = dir("keybindings-save-fail");
        let text = r#"{ "keybindings": [] }"#;
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        fs::create_dir(dir.join(format!("{KEYBINDINGS_FILE}.tmp"))).unwrap();
        let entry = json!({ "command": "kifu.next", "key": "g" });
        assert!(save_to(&dir, &edit(Some(vec![]), vec![], vec![entry])).is_err());
        assert_eq!(read_back(&dir), text);
    }

    /// Tauri コマンドの引数と戻り値の JSON の形。`src/entities/keybinding/api/keybindingsFile.ts` の型と揃える
    #[test]
    fn the_edit_and_the_outcome_go_on_the_wire_in_camel_case() {
        let edit: KeybindingsEdit = serde_json::from_value(
            json!({ "expected": null, "remove": [0], "append": [{ "command": "a", "key": "b" }] }),
        )
        .unwrap();
        assert_eq!(edit.expected, None);
        assert_eq!(edit.remove, vec![0]);
        let wire = |outcome: SaveOutcome| serde_json::to_value(outcome).unwrap();
        let missing = || KeybindingsFile::Missing;
        assert_eq!(
            wire(SaveOutcome::Saved { file: missing() }),
            json!({ "outcome": "saved", "file": { "stage": "missing" } })
        );
        assert_eq!(
            wire(SaveOutcome::Conflict { file: missing() }),
            json!({ "outcome": "conflict", "file": { "stage": "missing" } })
        );
        assert_eq!(
            wire(SaveOutcome::Blocked { file: missing() }),
            json!({ "outcome": "blocked", "file": { "stage": "missing" } })
        );
    }
}
