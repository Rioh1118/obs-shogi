//! アプリの設定（`app.json`）の形式と読み書き。

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};

use ::fs::path::resolved_spelling;
use ::fs::write::atomic_write;

use crate::stored_names::ENGINE_ROOT;

pub const CONFIG_FILE: &str = "app.json";

/// `app.json` の内容。Rust が読み取る項目だけを、フィールドとして宣言する。
///
/// 他の項目の名前と値の形式は、フロントエンド（`src/entities/app-config/model/types.ts`）が定義する。
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct AppConfig {
    /// ワークスペースのフォルダの絶対パス。
    pub root_dir: Option<String>,

    /// 他の項目。読み込んだ値を、検査しないで、保存するときに書き込む。エンジンのフォルダのパスの名前は、
    /// ここでは `engine_root`、ファイルでは `ai_root` である。
    #[serde(flatten)]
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
        let mut config: AppConfig = serde_json::from_str(&data).map_err(|e| e.to_string())?;
        config.extra = ENGINE_ROOT.to_code(config.extra);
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
    let stored = AppConfig {
        root_dir: config.root_dir.clone(),
        extra: ENGINE_ROOT.to_stored(config.extra.clone()),
    };
    let data = serde_json::to_string_pretty(&stored).map_err(|e| e.to_string())?;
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
    fn a_written_file_reads_back_with_the_items_rust_does_not_read() {
        let dir = dir("app-config-round-trip");
        let path = dir.join(CONFIG_FILE);
        fs::write(&path, r#"{"root_dir":"/kifu","dock_footer_items":["nps"]}"#).unwrap();

        let mut config = read_file_or_default(&path).unwrap();
        config.extra.insert("last_preset_id".into(), "p1".into());
        write_file(&path, &config).unwrap();

        let read = read_file_or_default(&path).unwrap();
        assert_eq!(read.root_dir.as_deref(), Some("/kifu"));
        assert_eq!(
            serde_json::Value::from(read.extra),
            serde_json::json!({ "last_preset_id": "p1", "dock_footer_items": ["nps"] })
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_engine_root_of_v0_6_0_is_read_and_written_under_the_name_in_the_file() {
        let dir = dir("app-config-engine-root");
        let path = dir.join(CONFIG_FILE);
        let v0_6_0 = serde_json::json!({
            "root_dir": "/kifu",
            "ai_root": "/ai",
            "last_preset_id": "p1",
            "dock_tabs": ["analysis"],
        });
        fs::write(&path, v0_6_0.to_string()).unwrap();

        let mut config = read_file_or_default(&path).unwrap();
        assert_eq!(
            serde_json::to_value(&config).unwrap(),
            serde_json::json!({
                "root_dir": "/kifu",
                "engine_root": "/ai",
                "last_preset_id": "p1",
                "dock_tabs": ["analysis"],
            })
        );
        write_file(&path, &config).unwrap();
        let written: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(written, v0_6_0);

        config.extra.insert("engine_root".into(), "/chosen".into());
        config.extra.insert("ai_root".into(), "/stale".into());
        write_file(&path, &config).unwrap();
        let read = read_file_or_default(&path).unwrap();
        assert_eq!(read.extra["engine_root"], "/chosen");
        assert!(!read.extra.contains_key("ai_root"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_name_of_v0_6_0_wins_when_the_file_has_both_names() {
        let dir = dir("app-config-both-names");
        let path = dir.join(CONFIG_FILE);
        for text in [
            r#"{"ai_root":"/old","engine_root":"/new"}"#,
            r#"{"engine_root":"/new","ai_root":"/old"}"#,
        ] {
            fs::write(&path, text).unwrap();
            assert_eq!(
                serde_json::Value::from(read_file_or_default(&path).unwrap().extra),
                serde_json::json!({ "engine_root": "/old" })
            );
        }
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
