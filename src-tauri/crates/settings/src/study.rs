//! 研究局面の形と置き場。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, Runtime};

use ::fs::write::atomic_write;

const STUDY_POSITIONS_FILE_NAME: &str = "study_positions.json";

/// 研究局面の整理の状態。画面の語と並びは TS の `STUDY_POSITION_STATES`
/// （`src/entities/study-positions/model/types.ts`）が持つ
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum StudyPositionState {
    #[default]
    Inbox,
    Active,
    Reference,
    Done,
}

/// 研究局面1件。日時は TS が書いた綴りのまま持ち、Rust は読まない
///
/// **欠けた欄は既定値で読む**（`#[serde(default)]` を外さない）。外したうえで欄を足すと、その欄を持たない
/// 既存利用者のファイルは1件の欠けで parse ごと落ち、一覧が丸ごと開けなくなる
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct StudyPosition {
    pub id: String,
    pub sfen: String,
    pub label: String,
    pub description: String,
    pub state: StudyPositionState,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    /// この版が知らない欄。**値として書き戻す**（`EnginePreset::extra` と同じ理由。先の版が足した欄を、
    /// 戻した版の保存1回で消さない）。TS は1件を spread で持ち回る
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// `study_positions.json` の中身。欠けた欄と知らない欄の扱いは [`StudyPosition`] と同じ
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct StudyPositionsFile {
    pub positions: Vec<StudyPosition>,
    /// この版が知らない最上位の欄。TS は読んだ値を保存のたびに添え直す
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

fn study_positions_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("failed to resolve app_config_dir: {e}"))?;

    Ok(config_dir.join(STUDY_POSITIONS_FILE_NAME))
}

/// 無いファイルと空白だけのファイルは0件で読む。読めないか壊れていれば `Err`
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

/// 研究局面を読む。無ければ0件。壊れていれば `Err` で、画面は読めるまで書かない
pub fn read_or_default<R: Runtime>(app: &AppHandle<R>) -> Result<StudyPositionsFile, String> {
    read_file_or_default(&study_positions_path(app)?)
}

/// 研究局面をファイルごと原子的に置き換える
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

    /// 無いファイルと、空白だけのファイルは0件として読む。空白だけを JSON として読むと
    /// parse に失敗し、画面は研究局面を1件も出せなくなる
    #[test]
    fn a_missing_or_blank_file_reads_as_empty() {
        let dir = dir("study-empty");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        assert!(read_file_or_default(&path).unwrap().positions.is_empty());

        fs::write(&path, " \n").unwrap();
        assert!(read_file_or_default(&path).unwrap().positions.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    /// 壊れたファイルは `Err` を返す。既定値で返すと、次の保存で壊れたファイルの中身を書き潰す
    #[test]
    fn a_broken_file_is_an_error() {
        let dir = dir("study-broken");
        let path = dir.join(STUDY_POSITIONS_FILE_NAME);
        fs::write(&path, r#"{"positions": ["#).unwrap();
        assert!(read_file_or_default(&path).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    /// 書いたものを読み直すと同じ件が出る。保存の形は camelCase の欄と小文字の状態で、
    /// TS の型（`src/entities/study-positions`）がこの綴りで読む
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

    /// 欄が欠けた件も読む。前の版が書いたファイルには、後の版が足した欄が無い。
    /// 1件でも parse に落ちると、一覧が丸ごと開けなくなる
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

    /// 知らない欄は、1件の中も最上位も、書き戻して残る。先の版で書いたあと古い版へ戻すと、
    /// 戻した版の保存1回で先の版の欄が消える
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
