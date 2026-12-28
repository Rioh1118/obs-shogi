//! 課題局面のファイル（`study_positions.json`）の形式と読み書き。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, Runtime};

use ::fs::write::atomic_write;

const STUDY_POSITIONS_FILE_NAME: &str = "study_positions.json";

/// 研究状態。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum StudyPositionState {
    #[default]
    Inbox,
    Active,
    Reference,
    Done,
}

/// 1件の課題局面。ファイルにないプロパティは既定値になる。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct StudyPosition {
    pub id: String,
    pub sfen: String,
    pub label: String,
    pub description: String,
    pub state: StudyPositionState,
    pub tags: Vec<String>,
    /// フロントエンドが作成する、ISO 8601 の形式の日時。`updated_at` も同じである。
    pub created_at: String,
    pub updated_at: String,
    #[serde(flatten)]
    /// このバージョンが定義していないプロパティ。読み込んだ値を、保存するときに書き込む。
    pub extra: Map<String, Value>,
}

/// `study_positions.json` の内容。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct StudyPositionsFile {
    pub positions: Vec<StudyPosition>,
    #[serde(flatten)]
    /// `StudyPosition::extra` と同じ。
    pub extra: Map<String, Value>,
}

fn study_positions_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("failed to resolve app_config_dir: {e}"))?;

    Ok(config_dir.join(STUDY_POSITIONS_FILE_NAME))
}

fn read_file_or_default(path: &Path) -> Result<StudyPositionsFile, String> {
    if !path.exists() {
        return Ok(StudyPositionsFile::default());
    }

    let text =
        fs::read_to_string(path).map_err(|e| format!("failed to read {}: {e}", path.display()))?;

    if text.trim().is_empty() {
        return Ok(StudyPositionsFile::default());
    }

    serde_json::from_str::<StudyPositionsFile>(&text)
        .map_err(|e| format!("failed to parse {}: {e}", path.display()))
}

fn write_file(path: &Path, input: &StudyPositionsFile) -> Result<(), String> {
    let text = serde_json::to_string_pretty(input)
        .map_err(|e| format!("failed to serialize study positions: {e}"))?;

    atomic_write(path, text.as_bytes())
        .map_err(|e| format!("failed to write {}: {e}", path.display()))
}

/// 課題局面を読み込む。ファイルがない場合と、内容が空白だけの場合は、0件を返す。
///
/// # エラー
///
/// ファイルを読み取れない場合と、`StudyPositionsFile` に変換できない場合に返す。
pub fn read_or_default<R: Runtime>(app: &AppHandle<R>) -> Result<StudyPositionsFile, String> {
    read_file_or_default(&study_positions_path(app)?)
}

/// ファイルの全体を `input` に置き換える。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn write<R: Runtime>(app: &AppHandle<R>, input: &StudyPositionsFile) -> Result<(), String> {
    write_file(&study_positions_path(app)?, input)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(tag: &str) -> PathBuf {
        test_support::dir::temp_dir(tag)
    }

    fn position(id: &str) -> StudyPosition {
        StudyPosition {
            id: id.to_string(),
            sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1".to_string(),
            label: "平手".to_string(),
            description: String::new(),
            state: StudyPositionState::Inbox,
            tags: vec!["序盤".to_string()],
            created_at: "2026-01-01T00:00:00Z".to_string(),
            updated_at: "2026-01-02T00:00:00Z".to_string(),
            extra: Map::new(),
        }
    }

    #[test]
    fn a_missing_or_blank_file_reads_as_empty() {
        let dir = dir("study-empty");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        assert!(read_file_or_default(&path).unwrap().positions.is_empty());

        fs::write(&path, " \n").unwrap();
        assert!(read_file_or_default(&path).unwrap().positions.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_file_is_an_error() {
        let dir = dir("study-broken");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        fs::write(&path, r#"{"positions": ["#).unwrap();
        assert!(read_file_or_default(&path).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_written_file_reads_back_in_the_wire_spelling() {
        let dir = dir("study-round-trip");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        let input = StudyPositionsFile {
            positions: vec![position("a")],
            extra: Map::new(),
        };

        write_file(&path, &input).unwrap();

        let written: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(written["positions"][0]["state"], "inbox");
        assert_eq!(written["positions"][0]["createdAt"], "2026-01-01T00:00:00Z");
        let read = read_file_or_default(&path).unwrap();
        assert_eq!(read.positions.len(), 1);
        assert_eq!(read.positions[0].updated_at, "2026-01-02T00:00:00Z");
        assert_eq!(read.positions[0].tags, ["序盤"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_position_missing_fields_reads_with_defaults() {
        let dir = dir("study-missing-fields");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        fs::write(
            &path,
            r#"{"positions":[{"id":"a","sfen":"9/9/9/9/9/9/9/9/9 b - 1"}]}"#,
        )
        .unwrap();

        let read = read_file_or_default(&path).expect("欄が欠けた件で落ちている");

        assert_eq!(read.positions[0].id, "a");
        assert_eq!(read.positions[0].state, StudyPositionState::Inbox);
        assert!(read.positions[0].tags.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fields_it_does_not_know_survive_a_write() {
        let dir = dir("study-unknown-fields");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        let newer = r#"{"version":2,"positions":[{"id":"a","sfen":"s","label":"","description":"","state":"inbox","tags":[],"createdAt":"","updatedAt":"","pinned":true}]}"#;
        fs::write(&path, newer).unwrap();

        let read = read_file_or_default(&path).unwrap();
        write_file(&path, &read).unwrap();

        let written: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(written["version"], 2);
        assert_eq!(written["positions"][0]["pinned"], true);
        let _ = fs::remove_dir_all(&dir);
    }
}
