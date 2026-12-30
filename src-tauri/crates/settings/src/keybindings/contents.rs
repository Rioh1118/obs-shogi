//! キーの割り当てのファイルの形式の判定。

use serde::Serialize;
use serde_json::{Map, Value};
use std::{fs, io, path::Path};

use crate::json_file::{whole_number, without_bom};

pub(super) const KEYBINDINGS_FILE: &str = "keybindings.json";

/// このバージョンが書き込むファイルの形式の番号。
pub(super) const CURRENT_VERSION: u64 = 1;

/// JSON として読み取れるが、キーの割り当てのファイルの形式と異なる理由。
#[derive(Debug, Serialize, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum ShapeProblem {
    NotAnObject,
    KeybindingsNotAnArray,
    VersionNotAPositiveInteger,
}

/// ファイルを読み込んだ結果。
#[derive(Debug, Serialize, PartialEq, ts_rs::TS)]
#[serde(
    tag = "stage",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum KeybindingsFile {
    Missing,
    /// `version` がない場合は1、`keybindings` がない場合は0件にする。`u64` の範囲を超える `version` は `u64::MAX` にする。
    Read {
        version: u64,
        #[ts(type = "unknown[]")]
        entries: Vec<Value>,
    },
    /// 構文解析が失敗した位置。行と列は1から数えて、列は文字の数である。
    InvalidJson {
        line: usize,
        column: usize,
    },
    WrongShape {
        problem: ShapeProblem,
    },
    Unreadable {
        reason: String,
    },
}

/// `dir` のキーの割り当てのファイルを読み込む。ファイルの作成と変更はしない。
pub fn load_from(dir: &Path) -> KeybindingsFile {
    read(dir).map_or_else(|unread| unread, Document::into_file)
}

/// `dir` のファイルを読み取る。`Err` は、項目を読み取れない結果である。
pub(super) fn read(dir: &Path) -> Result<Document, KeybindingsFile> {
    match fs::read(dir.join(KEYBINDINGS_FILE)) {
        Ok(bytes) => Document::parse(without_bom(&bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Err(KeybindingsFile::Missing),
        Err(e) => Err(KeybindingsFile::Unreadable {
            reason: e.to_string(),
        }),
    }
}

/// 項目を読み取れたファイルの内容。
pub(super) struct Document {
    pub version: u64,
    pub entries: Vec<Value>,
    /// 最上位の全部のプロパティ。`keybindings` の値は、書き込むときに `entries` で置き換える。
    top: Map<String, Value>,
}

impl Document {
    /// 項目がない、現在の形式の内容を返す。
    pub fn new() -> Self {
        Self {
            version: CURRENT_VERSION,
            entries: Vec::new(),
            top: Map::from_iter([("version".to_string(), Value::from(CURRENT_VERSION))]),
        }
    }

    fn parse(bytes: &[u8]) -> Result<Self, KeybindingsFile> {
        let wrong_shape = |problem| Err(KeybindingsFile::WrongShape { problem });
        if bytes.iter().all(u8::is_ascii_whitespace) {
            return Ok(Self::new());
        }
        let top = match serde_json::from_slice(bytes) {
            Ok(Value::Object(top)) => top,
            Ok(_) => return wrong_shape(ShapeProblem::NotAnObject),
            Err(e) => return Err(invalid_json(bytes, &e)),
        };
        let version = match top.get("version").map(whole_number) {
            None => 1,
            Some(None | Some(0)) => return wrong_shape(ShapeProblem::VersionNotAPositiveInteger),
            Some(Some(version)) => version,
        };
        let entries = match top.get("keybindings") {
            None => Vec::new(),
            Some(Value::Array(entries)) => entries.clone(),
            Some(_) => return wrong_shape(ShapeProblem::KeybindingsNotAnArray),
        };
        Ok(Self {
            version,
            entries,
            top,
        })
    }

    pub fn into_file(self) -> KeybindingsFile {
        KeybindingsFile::Read {
            version: self.version,
            entries: self.entries,
        }
    }

    /// ファイルに書き込む内容を返す。`keybindings` がなかった場合は、末尾に追加する。
    pub fn into_text(mut self) -> serde_json::Result<String> {
        self.top
            .insert("keybindings".to_string(), Value::Array(self.entries));
        Ok(serde_json::to_string_pretty(&self.top)? + "\n")
    }
}

fn invalid_json(bytes: &[u8], error: &serde_json::Error) -> KeybindingsFile {
    let line = bytes
        .split(|byte| *byte == b'\n')
        .nth(error.line().saturating_sub(1))
        .unwrap_or_default();
    let before = &line[..error.column().min(line.len())];
    KeybindingsFile::InvalidJson {
        line: error.line(),
        column: String::from_utf8_lossy(before).chars().count().max(1),
    }
}
