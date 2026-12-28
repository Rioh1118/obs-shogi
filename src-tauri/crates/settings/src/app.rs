//! アプリの設定（`app.json`）の形式と読み書き。

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};

use ::fs::path::resolved_spelling;
use ::fs::write::atomic_write;

pub const CONFIG_FILE: &str = "app.json";

/// `app.json` の内容。ファイルにないフィールドは `None` になる。
///
/// `dock_tabs`、`analysis_display_mode`、`mate_search_limit` に設定できる値は、フロントエンドが定義する。
/// このクレートは、値を検査しない。
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct AppConfig {
    /// ワークスペースのフォルダの絶対パス。
    pub root_dir: Option<String>,
    /// 評価関数と定跡のフォルダの絶対パス。
    pub ai_root: Option<String>,
    pub last_preset_id: Option<String>,

    pub dock_tabs: Option<Vec<String>>,
    /// 起動時に表示するドックのタブ。`None` の場合は `dock_last_tab` を表示する。
    pub dock_startup_tab: Option<String>,
    pub dock_last_tab: Option<String>,
    /// `None` の場合は表示しない。
    pub show_evaluation_bar: Option<bool>,
    pub analysis_display_mode: Option<String>,
    pub mate_preset_id: Option<String>,
    pub mate_search_limit: Option<String>,
    pub book_recent_paths: Option<Vec<String>>,
    /// `save_dir_` で開始する3つのフィールドは、ワークスペースからの相対パスである。
    /// 空の文字列は、ワークスペースのフォルダを示す。
    pub save_dir_create_file: Option<String>,
    pub save_dir_study_position: Option<String>,
    pub save_dir_recent: Option<Vec<String>>,

    #[serde(flatten)]
    /// このバージョンが定義していないフィールド。読み込んだ値を、保存するときに書き込む。
    pub extra: serde_json::Map<String, serde_json::Value>,
}

/// `app.json` のパスを返す。ファイルが存在するかどうかは確認しない。
///
/// # エラー
///
/// 設定のフォルダのパスを取得できない場合に返す。
pub fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(CONFIG_FILE))
}

/// 設定を読み込む。ファイルがない場合は既定値を返す。
///
/// `root_dir` は、`fs::path::resolved_spelling` の表記に変換して返す。解決できない場合は、ファイルの値を返す。
///
/// # エラー
///
/// ファイルを読み取れない場合と、JSON として読み取れない場合に返す。
pub fn read_or_default(app: &AppHandle) -> Result<AppConfig, String> {
    read_file_or_default(&config_path(app)?)
}

fn read_file_or_default(path: &Path) -> Result<AppConfig, String> {
    if path.exists() {
        let data = fs::read_to_string(path).map_err(|e| e.to_string())?;
        let config = serde_json::from_str(&data).map_err(|e| e.to_string())?;
        Ok(spell_root_as_walked(config))
    } else {
        Ok(AppConfig::default())
    }
}

fn spell_root_as_walked(mut config: AppConfig) -> AppConfig {
    let resolved = config
        .root_dir
        .as_deref()
        .and_then(|root| resolved_spelling(Path::new(root)).ok());
    if let Some(resolved) = resolved {
        config.root_dir = Some(resolved.to_string_lossy().into_owned());
    }
    config
}

/// ファイルの全体を `config` に置き換える。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn write(app: &AppHandle, config: &AppConfig) -> Result<(), String> {
    write_file(&config_path(app)?, config)
}

fn write_file(path: &Path, config: &AppConfig) -> Result<(), String> {
    let data = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    atomic_write(path, data.as_bytes()).map_err(|e| e.to_string())
}

/// 設定のファイルの名前を `app.json.broken` に変更して、変更後のパスを返す。ファイルがない場合は `None` を返す。
///
/// 同じ名前のファイルがある場合は、末尾に `.1` から `.99` の番号を付ける。
/// 番号を全部使用している場合は、`.99` のファイルを置き換える。
///
/// # エラー
///
/// 名前の変更に失敗した場合に返す。
pub fn back_up_broken(app: &AppHandle) -> Result<Option<String>, String> {
    back_up_file(&config_path(app)?)
}

fn back_up_file(path: &Path) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }

    let mut backup = path.with_extension("json.broken");
    for n in 1..100 {
        if !backup.exists() {
            break;
        }
        backup = path.with_extension(format!("json.broken.{n}"));
    }

    fs::rename(path, &backup).map_err(|e| e.to_string())?;
    Ok(Some(backup.to_string_lossy().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_config_that_predates_the_display_fields() {
        let old = r#"{"root_dir":"/kifu","ai_root":null,"last_preset_id":"p1"}"#;

        let config: AppConfig = serde_json::from_str(old).expect("古い app.json を読めていない");

        assert_eq!(config.root_dir.as_deref(), Some("/kifu"));
        assert_eq!(config.last_preset_id.as_deref(), Some("p1"));
        assert_eq!(config.dock_tabs, None);
        assert_eq!(config.dock_startup_tab, None);
        assert_eq!(config.dock_last_tab, None);
        assert_eq!(config.show_evaluation_bar, None);
        assert_eq!(config.analysis_display_mode, None);
        assert_eq!(config.mate_preset_id, None);
        assert_eq!(config.mate_search_limit, None);
        assert_eq!(config.save_dir_create_file, None);
        assert_eq!(config.save_dir_study_position, None);
        assert_eq!(config.save_dir_recent, None);
        assert!(config.extra.is_empty());
    }

    #[test]
    fn keeps_fields_it_does_not_know() {
        let newer = r#"{"root_dir":"/kifu","dock_tabs":["analysis"],"dock_footer_items":["nps"]}"#;

        let config: AppConfig = serde_json::from_str(newer).expect("知らない欄で落ちている");

        assert_eq!(config.root_dir.as_deref(), Some("/kifu"));
        assert_eq!(
            config.dock_tabs.as_deref(),
            Some(["analysis".to_string()].as_slice())
        );

        let written = serde_json::to_string(&config).expect("書き戻せない");
        assert!(
            written.contains("dock_footer_items"),
            "知らない欄が書き戻しで消えている: {written}"
        );
    }

    fn dir(tag: &str) -> PathBuf {
        test_support::dir::temp_dir(tag)
    }

    #[test]
    fn a_missing_file_reads_as_default_and_a_broken_one_is_an_error() {
        let dir = dir("app-config-read");
        let path = dir.join(CONFIG_FILE);
        assert_eq!(read_file_or_default(&path).unwrap().root_dir, None);

        fs::write(&path, r#"{"root_dir": "/kifu""#).unwrap();
        assert!(read_file_or_default(&path).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn the_root_is_read_in_the_spelling_the_tree_walks() {
        let dir = dir("app-config-root-spelling");
        fs::create_dir_all(dir.join("ws")).unwrap();
        std::os::unix::fs::symlink(dir.join("ws"), dir.join("link")).unwrap();
        let path = dir.join(CONFIG_FILE);
        let write_root = |root: &Path| {
            let json = serde_json::json!({ "root_dir": root.to_string_lossy() });
            fs::write(&path, json.to_string()).unwrap();
        };

        write_root(&dir.join("link"));
        let walked = fs::canonicalize(dir.join("ws")).unwrap();
        assert_eq!(
            read_file_or_default(&path).unwrap().root_dir.as_deref(),
            Some(walked.to_string_lossy().as_ref())
        );

        write_root(&dir.join("missing"));
        assert_eq!(
            read_file_or_default(&path).unwrap().root_dir.as_deref(),
            Some(dir.join("missing").to_string_lossy().as_ref())
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_written_file_reads_back_with_the_fields_it_does_not_know() {
        let dir = dir("app-config-round-trip");
        let path = dir.join(CONFIG_FILE);
        fs::write(&path, r#"{"root_dir":"/kifu","dock_footer_items":["nps"]}"#).unwrap();

        let mut config = read_file_or_default(&path).unwrap();
        config.last_preset_id = Some("p1".to_string());
        write_file(&path, &config).unwrap();

        let read = read_file_or_default(&path).unwrap();
        assert_eq!(read.root_dir.as_deref(), Some("/kifu"));
        assert_eq!(read.last_preset_id.as_deref(), Some("p1"));
        assert!(read.extra.contains_key("dock_footer_items"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_file_is_moved_aside_without_overwriting_earlier_backups() {
        let dir = dir("app-config-backup");
        let path = dir.join(CONFIG_FILE);
        assert_eq!(back_up_file(&path).unwrap(), None);

        fs::write(&path, "first").unwrap();
        let first = back_up_file(&path).unwrap().expect("退避していない");
        assert_eq!(Path::new(&first), dir.join("app.json.broken"));

        fs::write(&path, "second").unwrap();
        let second = back_up_file(&path).unwrap().expect("退避していない");
        assert_eq!(Path::new(&second), dir.join("app.json.broken.1"));

        assert_eq!(fs::read(&first).unwrap(), b"first");
        assert_eq!(fs::read(&second).unwrap(), b"second");
        assert!(!path.exists(), "元の場所に残っている");
        let _ = fs::remove_dir_all(&dir);
    }
}
