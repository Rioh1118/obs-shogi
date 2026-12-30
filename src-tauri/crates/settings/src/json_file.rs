//! 1つの値を保存する JSON のファイルの読み書きと、利用者が編集した JSON の判定。

use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use ::fs::write::atomic_write;

/// ファイルを読み書きできない理由。`Display` は、操作とパスを含む文である。
#[derive(Debug, thiserror::Error)]
#[error("failed to {operation} {}: {reason}", path.display())]
pub struct JsonFileError {
    operation: &'static str,
    path: PathBuf,
    reason: io::Error,
}

impl JsonFileError {
    fn new(operation: &'static str, path: &Path, reason: impl Into<io::Error>) -> Self {
        Self {
            operation,
            path: path.to_path_buf(),
            reason: reason.into(),
        }
    }

    /// 操作とパスを含まない、OS またはライブラリのエラーを返す。
    pub fn reason(&self) -> &io::Error {
        &self.reason
    }
}

/// ファイルの内容を返す。ファイルがない場合は `None` を返す。
///
/// # エラー
///
/// ファイルを読み取れない場合と、UTF-8 ではない場合に返す。
pub fn read_text(path: &Path) -> Result<Option<String>, JsonFileError> {
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| JsonFileError::new("read", path, e))
}

/// `path` から読み取った `text` を変換する。
///
/// # エラー
///
/// JSON ではない場合と、`T` に変換できない場合に返す。
pub fn parse<T: DeserializeOwned>(path: &Path, text: &str) -> Result<T, JsonFileError> {
    serde_json::from_str(text).map_err(|e| JsonFileError::new("parse", path, e))
}

/// ファイルの全体を `value` に置き換える。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn write<T: Serialize>(path: &Path, value: &T) -> Result<(), JsonFileError> {
    serde_json::to_vec_pretty(value)
        .map_err(io::Error::from)
        .and_then(|bytes| atomic_write(path, &bytes))
        .map_err(|e| JsonFileError::new("write", path, e))
}

/// 先頭の UTF-8 の BOM を除いて返す。
pub fn without_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes)
}

/// 0以上の整数を返す。`2.0` の表記も整数とみなす。`u64` の範囲を超える値は `u64::MAX` にする。
pub fn whole_number(value: &Value) -> Option<u64> {
    value.as_u64().or_else(|| {
        value
            .as_f64()
            .filter(|number| *number >= 0.0 && number.fract() == 0.0)
            .map(|number| number as u64)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_failure_names_the_operation_and_the_path_apart_from_the_reason() {
        let dir = test_support::dir::temp_dir("json-file-failures");
        let path = dir.join("x.json");
        let at = path.display();

        let parsed = parse::<Value>(&path, "{").unwrap_err();
        let reason = "EOF while parsing an object at line 1 column 1";
        assert_eq!(parsed.reason().to_string(), reason);
        assert_eq!(
            parsed.to_string(),
            format!("failed to parse {at}: {reason}")
        );

        fs::create_dir(&path).unwrap();
        let read = read_text(&path).unwrap_err().to_string();
        assert!(
            read.starts_with(&format!("failed to read {at}: ")),
            "{read}"
        );
        let written = write(&path, &json!({})).unwrap_err().to_string();
        assert!(
            written.starts_with(&format!("failed to write {at}: ")),
            "{written}"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn whole_numbers_are_told_from_other_values() {
        let cases = [
            (json!(0), Some(0)),
            (json!(2.0), Some(2)),
            (json!(1e30), Some(u64::MAX)),
            (json!(-1), None),
            (json!(-1.0), None),
            (json!(1.5), None),
            (json!("1"), None),
            (json!(null), None),
        ];
        for (value, expected) in cases {
            assert_eq!(whole_number(&value), expected, "{value}");
        }
    }
}
