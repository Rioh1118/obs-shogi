//! アプリの設定（`app.json`）の形式と読み書き。

use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use ::fs::path::resolved_spelling;

use crate::json_file::{self, JsonFileError};
use crate::stored_names::ENGINE_ROOT;

pub const CONFIG_FILE: &str = "app.json";

const LAST_BACKUP_NUMBER: u32 = 99;

/// `app.json` の内容。Rust が読み取る項目だけを、フィールドとして宣言する。
///
/// 他の項目の名前と値の形式は、フロントエンド（`src/entities/app-config/model/types.ts`）が定義する。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct AppConfig {
    /// ワークスペースのフォルダの絶対パス。
    pub root_dir: Option<String>,

    /// 他の項目。読み込んだ値を、検査しないで、保存するときに書き込む。エンジンのフォルダのパスの名前は、
    /// ここでは `engine_root`、ファイルでは `ai_root` である。
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

/// `dir` の設定を読み込む。ファイルがない場合は既定値を返す。
///
/// `root_dir` は、`fs::path::resolved_spelling` の表記に変換して返す。解決できない場合は、ファイルの値を返す。
///
/// # エラー
///
/// ファイルを読み取れない場合と、`AppConfig` に変換できない場合に返す。
pub fn load_from(dir: &Path) -> Result<AppConfig, JsonFileError> {
    let path = dir.join(CONFIG_FILE);
    let Some(text) = json_file::read_text(&path)? else {
        return Ok(AppConfig::default());
    };
    let stored: AppConfig = json_file::parse(&path, &text)?;
    Ok(AppConfig {
        root_dir: stored.root_dir.map(spelled_as_walked),
        extra: ENGINE_ROOT.to_code(stored.extra),
    })
}

fn spelled_as_walked(root: String) -> String {
    match resolved_spelling(Path::new(&root)) {
        Ok(resolved) => resolved.to_string_lossy().into_owned(),
        Err(_) => root,
    }
}

/// `dir` の設定の全体を `config` に置き換える。
///
/// # エラー
///
/// 書き込みに失敗した場合に返す。元のファイルは変更しない。
pub fn save_to(dir: &Path, config: AppConfig) -> Result<(), JsonFileError> {
    let stored = AppConfig {
        extra: ENGINE_ROOT.to_stored(config.extra),
        ..config
    };
    json_file::write(&dir.join(CONFIG_FILE), &stored)
}

/// `dir` の設定のファイルの名前を `app.json.broken` に変更して、変更後のパスを返す。ファイルがない場合は
/// `None` を返す。
///
/// 同じ名前のファイルがある場合は、末尾に `.1` から `.99` の番号を付ける。
/// 番号を全部使用している場合は、`.99` のファイルを置き換える。
///
/// # エラー
///
/// 名前の変更に失敗した場合に返す。
pub fn back_up_broken(dir: &Path) -> io::Result<Option<PathBuf>> {
    let path = dir.join(CONFIG_FILE);
    if !path.exists() {
        return Ok(None);
    }
    let numbered = |n| dir.join(format!("{CONFIG_FILE}.broken.{n}"));
    let backup = std::iter::once(dir.join(format!("{CONFIG_FILE}.broken")))
        .chain((1..LAST_BACKUP_NUMBER).map(numbered))
        .find(|candidate| !candidate.exists())
        .unwrap_or_else(|| numbered(LAST_BACKUP_NUMBER));
    fs::rename(&path, &backup)?;
    Ok(Some(backup))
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
        assert_eq!(load_from(&dir).unwrap().root_dir, None);

        fs::write(&path, r#"{"root_dir": "/kifu""#).unwrap();
        assert!(load_from(&dir).is_err());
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
            load_from(&dir).unwrap().root_dir.as_deref(),
            Some(walked.to_string_lossy().as_ref())
        );

        write_root(&dir.join("missing"));
        assert_eq!(
            load_from(&dir).unwrap().root_dir.as_deref(),
            Some(dir.join("missing").to_string_lossy().as_ref())
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_written_file_reads_back_with_the_items_rust_does_not_read() {
        let dir = dir("app-config-round-trip");
        let path = dir.join(CONFIG_FILE);
        fs::write(&path, r#"{"root_dir":"/kifu","dock_footer_items":["nps"]}"#).unwrap();

        let mut config = load_from(&dir).unwrap();
        config.extra.insert("last_preset_id".into(), "p1".into());
        save_to(&dir, config.clone()).unwrap();

        let read = load_from(&dir).unwrap();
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

        let mut config = load_from(&dir).unwrap();
        assert_eq!(
            serde_json::to_value(&config).unwrap(),
            serde_json::json!({
                "root_dir": "/kifu",
                "engine_root": "/ai",
                "last_preset_id": "p1",
                "dock_tabs": ["analysis"],
            })
        );
        save_to(&dir, config.clone()).unwrap();
        let written: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(written, v0_6_0);

        config.extra.insert("engine_root".into(), "/chosen".into());
        config.extra.insert("ai_root".into(), "/stale".into());
        save_to(&dir, config.clone()).unwrap();
        let read = load_from(&dir).unwrap();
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
                serde_json::Value::from(load_from(&dir).unwrap().extra),
                serde_json::json!({ "engine_root": "/old" })
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_file_is_moved_aside_without_overwriting_earlier_backups() {
        let dir = dir("app-config-backup");
        let path = dir.join(CONFIG_FILE);
        assert_eq!(back_up_broken(&dir).unwrap(), None);

        fs::write(&path, "first").unwrap();
        let first = back_up_broken(&dir).unwrap().expect("退避していない");
        assert_eq!(first, dir.join("app.json.broken"));

        fs::write(&path, "second").unwrap();
        let second = back_up_broken(&dir).unwrap().expect("退避していない");
        assert_eq!(second, dir.join("app.json.broken.1"));

        assert_eq!(fs::read(&first).unwrap(), b"first");
        assert_eq!(fs::read(&second).unwrap(), b"second");
        assert!(!path.exists(), "元の場所に残っている");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_last_backup_number_is_reused() {
        let dir = dir("app-config-backup-full");
        fs::write(dir.join("app.json.broken"), "0").unwrap();
        for n in 1..=99 {
            fs::write(dir.join(format!("app.json.broken.{n}")), "older").unwrap();
        }
        fs::write(dir.join(CONFIG_FILE), "newest").unwrap();

        let backup = back_up_broken(&dir).unwrap().expect("退避していない");

        assert_eq!(backup, dir.join("app.json.broken.99"));
        assert_eq!(fs::read(&backup).unwrap(), b"newest");
        assert_eq!(fs::read(dir.join("app.json.broken.98")).unwrap(), b"older");
        let _ = fs::remove_dir_all(&dir);
    }
}
