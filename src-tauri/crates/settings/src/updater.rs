//! アプリの更新の確認の記録（`updater.json`）の形式と読み書き。

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, Runtime};

use ::fs::write::atomic_write;

pub const UPDATER_FILE: &str = "updater.json";

/// `updater.json` の内容。
#[derive(Serialize, Deserialize, Default, Clone, ts_rs::TS)]
#[serde(default, rename_all = "camelCase")]
pub struct UpdaterState {
    /// 利用者がスキップしたバージョン。
    pub skipped_version: Option<String>,

    /// 更新の確認が最後に成功した時刻。UNIX 時刻のミリ秒である。
    pub last_checked_ms: Option<u64>,
}

fn updater_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(UPDATER_FILE))
}

/// 記録を読み込む。ファイルがない場合と、読み取れない場合は、既定値を返す。
///
/// # エラー
///
/// 設定のフォルダのパスを取得できない場合に返す。
pub fn read_or_default<R: Runtime>(app: &AppHandle<R>) -> Result<UpdaterState, String> {
    read_file_or_default(&updater_path(app)?)
}

fn read_file_or_default(path: &Path) -> Result<UpdaterState, String> {
    if !path.exists() {
        return Ok(UpdaterState::default());
    }
    let Ok(data) = fs::read_to_string(path) else {
        return Ok(UpdaterState::default());
    };
    Ok(serde_json::from_str(&data).unwrap_or_default())
}

/// ファイルの全体を `state` に置き換える。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn write<R: Runtime>(app: &AppHandle<R>, state: &UpdaterState) -> Result<(), String> {
    write_file(&updater_path(app)?, state)
}

fn write_file(path: &Path, state: &UpdaterState) -> Result<(), String> {
    let data = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    atomic_write(path, data.as_bytes()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(tag: &str) -> PathBuf {
        test_support::dir::temp_dir(tag)
    }

    #[test]
    fn a_missing_broken_or_unreadable_file_reads_as_default() {
        let dir = dir("updater-read");
        let path = dir.join(UPDATER_FILE);
        assert_eq!(read_file_or_default(&path).unwrap().skipped_version, None);

        fs::write(&path, r#"{"skippedVersion": "#).unwrap();
        assert_eq!(read_file_or_default(&path).unwrap().skipped_version, None);

        fs::remove_file(&path).unwrap();
        fs::create_dir(&path).unwrap();
        assert_eq!(read_file_or_default(&path).unwrap().skipped_version, None);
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

        write_file(&path, &state).unwrap();

        let written: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(written["skippedVersion"], "0.9.0");
        let read = read_file_or_default(&path).unwrap();
        assert_eq!(read.skipped_version.as_deref(), Some("0.9.0"));
        assert_eq!(read.last_checked_ms, Some(1_700_000_000_000));
        let _ = fs::remove_dir_all(&dir);
    }
}
