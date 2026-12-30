//! プリセットのファイルの形式の判定と、書き込む内容の作成。

use serde_json::{Map, Value};

use crate::json_file::{whole_number, without_bom};
use crate::stored_names::PROFILE_NAME;

use super::types::EnginePreset;

pub const PRESETS_FILE: &str = "engine_presets.json";

/// このバージョンが書き込むファイルの形式の番号。
pub const CURRENT_VERSION: u64 = 2;

/// ファイルの内容の判定の結果。
pub enum Contents {
    /// 現在のバージョンか、旧いバージョンの形式。
    Readable { version: u64, document: Document },
    /// 新しいバージョンの形式。`presets` は、このバージョンの形式で読み取れたプリセットだけである。
    Newer {
        version: u64,
        presets: Vec<EnginePreset>,
    },
    /// プリセットの形式として読み取れない。
    Broken,
}

/// 書き込めるファイルの内容。
#[derive(Default)]
pub struct Document {
    pub presets: Vec<EnginePreset>,
    /// 読み取れないプリセットの、ファイルの値。
    pub unreadable: Vec<Value>,
    /// 最上位の、このバージョンが定義していないプロパティ。
    pub extra: Map<String, Value>,
}

impl Contents {
    pub fn parse(bytes: &[u8]) -> Self {
        let Ok(Value::Object(mut top)) = serde_json::from_slice(without_bom(bytes)) else {
            return Self::Broken;
        };
        let version = match top.remove("version") {
            None | Some(Value::Null) => 1,
            Some(version) => match whole_number(&version) {
                Some(version) => version,
                None => return Self::Broken,
            },
        };
        let entries = match top.remove("presets") {
            None => Vec::new(),
            Some(Value::Array(entries)) => entries,
            Some(_) if version > CURRENT_VERSION => Vec::new(),
            Some(_) => return Self::Broken,
        };
        let (presets, unreadable) = split_entries(entries);
        if version > CURRENT_VERSION {
            return Self::Newer { version, presets };
        }
        let document = Document {
            presets,
            unreadable,
            extra: top,
        };
        Self::Readable { version, document }
    }
}

fn split_entries(entries: Vec<Value>) -> (Vec<EnginePreset>, Vec<Value>) {
    let mut presets = Vec::new();
    let mut unreadable = Vec::new();
    for entry in entries {
        let in_code_names = renamed(entry.clone(), |entry| PROFILE_NAME.to_code(entry));
        match serde_json::from_value::<EnginePreset>(in_code_names) {
            Ok(preset) if preset.has_id() => presets.push(preset),
            _ => unreadable.push(entry),
        }
    }
    (presets, unreadable)
}

fn renamed(entry: Value, rename: impl FnOnce(Map<String, Value>) -> Map<String, Value>) -> Value {
    match entry {
        Value::Object(properties) => Value::Object(rename(properties)),
        other => other,
    }
}

impl Document {
    /// 現在のバージョンの形式で、ファイルに書き込む内容を返す。読み取れないプリセットは、末尾に追加する。
    pub fn to_bytes(&self) -> serde_json::Result<Vec<u8>> {
        let mut entries = Vec::with_capacity(self.presets.len() + self.unreadable.len());
        for preset in &self.presets {
            let entry = serde_json::to_value(preset)?;
            entries.push(renamed(entry, |entry| PROFILE_NAME.to_stored(entry)));
        }
        entries.extend_from_slice(&self.unreadable);

        let mut top = self.extra.clone();
        top.insert("version".to_string(), Value::from(CURRENT_VERSION));
        top.insert("presets".to_string(), Value::Array(entries));
        serde_json::to_vec_pretty(&top)
    }
}

/// ファイルの内容を識別する値を返す。内容の FNV-1a の64ビットのハッシュと、バイト数である。
pub fn revision_of(bytes: &[u8]) -> String {
    const OFFSET_BASIS: u64 = 0xcbf2_9ce4_8422_2325;
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    let hash = bytes.iter().fold(OFFSET_BASIS, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(PRIME)
    });
    format!("{hash:016x}-{}", bytes.len())
}
