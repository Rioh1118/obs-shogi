//! アプリの更新の確認の記録（`updater.json`）の形式と読み書き。

use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::json_file::{self, JsonFileError};

const UPDATER_FILE: &str = "updater.json";

/// `updater.json` の内容。
#[derive(Serialize, Deserialize, Default, Clone, ts_rs::TS)]
#[serde(default, rename_all = "camelCase")]
pub struct UpdaterState {
    /// 利用者がスキップしたバージョン。
    pub skipped_version: Option<String>,

    /// 更新の確認が最後に成功した時刻。UNIX 時刻のミリ秒である。
    pub last_checked_ms: Option<u64>,
}

/// `dir` の記録を読み込む。ファイルがない場合と、読み取れない場合は、既定値を返す。
pub fn load_from(dir: &Path) -> UpdaterState {
    let path = dir.join(UPDATER_FILE);
    match json_file::read_text(&path) {
        Ok(Some(text)) => json_file::parse(&path, &text).unwrap_or_default(),
        Ok(None) | Err(_) => UpdaterState::default(),
    }
}

/// `dir` の記録の全体を `state` に置き換える。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn save_to(dir: &Path, state: &UpdaterState) -> Result<(), JsonFileError> {
    json_file::write(&dir.join(UPDATER_FILE), state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, path::PathBuf};

    fn dir(tag: &str) -> PathBuf {
        test_support::dir::temp_dir(tag)
    }

    #[test]
    fn a_missing_broken_or_unreadable_file_reads_as_default() {
        let dir = dir("updater-read");
        let path = dir.join(UPDATER_FILE);
        assert_eq!(load_from(&dir).skipped_version, None);

        fs::write(&path, r#"{"skippedVersion": "#).unwrap();
        assert_eq!(load_from(&dir).skipped_version, None);

        fs::remove_file(&path).unwrap();
        fs::create_dir(&path).unwrap();
        assert_eq!(load_from(&dir).skipped_version, None);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_written_file_reads_back_in_the_wire_spelling() {
        let dir = dir("updater-round-trip");
        let path = dir.join(UPDATER_FILE);
        let state = UpdaterState {
            skipped_version: Some("0.9.0".to_string()),
            last_checked_ms: Some(1_700_000_000_000),
        };

        save_to(&dir, &state).unwrap();

        let written: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(written["skippedVersion"], "0.9.0");
        let read = load_from(&dir);
        assert_eq!(read.skipped_version.as_deref(), Some("0.9.0"));
        assert_eq!(read.last_checked_ms, Some(1_700_000_000_000));
        let _ = fs::remove_dir_all(&dir);
    }
}
