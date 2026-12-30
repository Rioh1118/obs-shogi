//! キーの割り当てのファイルへの変更の適用。画面が読み込んだ後のファイルの変更を検出する。

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{io, path::Path};

use ::fs::write::atomic_write;

use super::contents::{
    load_from, read, Document, KeybindingsFile, CURRENT_VERSION, KEYBINDINGS_FILE,
};

/// ファイルへの1回の変更。
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct KeybindingsEdit {
    /// 変更を作成した時点で読み込んでいた項目。ファイルがなかった場合は `None` である。
    #[ts(type = "unknown[] | null")]
    pub expected: Option<Vec<Value>>,
    /// 削除する項目の、`expected` の中の0から数えた位置。
    pub remove: Vec<usize>,
    /// 末尾に追加する項目。
    #[ts(type = "unknown[]")]
    pub append: Vec<Value>,
}

/// 変更を適用した結果。`file` は、処理の後のファイルの内容である。
#[derive(Debug, Serialize, PartialEq, ts_rs::TS)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SaveOutcome {
    Saved {
        file: KeybindingsFile,
    },
    /// ファイルの項目が `KeybindingsEdit::expected` と異なるので、書き込んでいない。
    Conflict {
        file: KeybindingsFile,
    },
    /// ファイルを読み取れないか、新しいバージョンのファイルなので、書き込んでいない。
    Blocked {
        file: KeybindingsFile,
    },
}

/// `dir` のファイルを読み込み直して、`edit` を適用した内容に置き換える。
///
/// 変更しない項目と、このバージョンが定義していないプロパティは、値と順序を変更しないで書き込む。
/// ファイルがない場合は作成する。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn save_to(dir: &Path, edit: &KeybindingsEdit) -> io::Result<SaveOutcome> {
    let current = match read(dir) {
        Ok(newer) if newer.version > CURRENT_VERSION => {
            return Ok(SaveOutcome::Blocked {
                file: newer.into_file(),
            })
        }
        Ok(document) => Some(document),
        Err(KeybindingsFile::Missing) => None,
        Err(file) => return Ok(SaveOutcome::Blocked { file }),
    };
    if !edit.was_made_from(current.as_ref().map(|document| &document.entries[..])) {
        let file = current.map_or(KeybindingsFile::Missing, Document::into_file);
        return Ok(SaveOutcome::Conflict { file });
    }

    let mut document = current.unwrap_or_else(Document::new);
    edit.apply_to(&mut document.entries);
    atomic_write(
        &dir.join(KEYBINDINGS_FILE),
        document.into_text()?.as_bytes(),
    )?;
    Ok(SaveOutcome::Saved {
        file: load_from(dir),
    })
}

impl KeybindingsEdit {
    /// ファイルの現在の項目 `entries` に、この変更を適用できるかどうかを返す。`None` はファイルがないことを示す。
    fn was_made_from(&self, entries: Option<&[Value]>) -> bool {
        let is_unchanged = match (&self.expected, entries) {
            (None, None) => true,
            (Some(seen), Some(entries)) => all_same(seen, entries),
            _ => false,
        };
        let count = entries.map_or(0, <[Value]>::len);
        is_unchanged && self.remove.iter().all(|index| *index < count)
    }

    fn apply_to(&self, entries: &mut Vec<Value>) {
        let mut index = 0..;
        entries.retain(|_| {
            index
                .next()
                .is_some_and(|index| !self.remove.contains(&index))
        });
        entries.extend_from_slice(&self.append);
    }
}

fn all_same(seen: &[Value], now: &[Value]) -> bool {
    seen.len() == now.len() && seen.iter().zip(now).all(|(seen, now)| same(seen, now))
}

// JavaScript の数値は64ビットの浮動小数点数なので、フロントエンドが送り返す数値は、
// ファイルの整数と表記または精度が異なる場合がある。
fn same(seen: &Value, now: &Value) -> bool {
    match (seen, now) {
        (Value::Number(seen), Value::Number(now)) => seen.as_f64() == now.as_f64(),
        (Value::Array(seen), Value::Array(now)) => all_same(seen, now),
        (Value::Object(seen), Value::Object(now)) => {
            seen.len() == now.len()
                && seen
                    .iter()
                    .all(|(name, value)| now.get(name).is_some_and(|now| same(value, now)))
        }
        _ => seen == now,
    }
}
