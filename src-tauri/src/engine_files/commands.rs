//! エンジンのフォルダの Tauri コマンド。全部の処理を `spawn_blocking` で実行する。
//!
//! `engine_root` はワークスペースの外にあるので、`validate_under_root` で検査しない。
//! 作成するフォルダの名前は `validate_new_name` で検査する。

use std::path::Path;
use tauri::command;

use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::validate_new_name;

use super::engines_dir::{self, ENGINES_DIR};
use super::index::{self, EngineFilesIndex};
use super::profile;

/// エンジンのフォルダを読み取って、エンジン、評価関数、定跡の候補を返す。
///
/// # エラー
///
/// `engine_root` がフォルダではない場合と、フォルダを開けない場合に、画面に理由として表示する英語の文を返す。
#[command]
pub async fn scan_engine_root(engine_root: String) -> Result<EngineFilesIndex, String> {
    tokio::task::spawn_blocking(move || {
        require_engine_root(&engine_root)?;
        index::read(engine_root)
    })
    .await
    .map_err(|e| format!("failed to run the scan task: {e}"))?
}

/// `<engine_root>/engines` を作成して、パスを返す。存在する場合は、変更しないでパスを返す。
///
/// # エラー
///
/// `engine_root` がフォルダではない場合、`engines` という名前の、フォルダではない項目がある場合、
/// 作成に失敗した場合に、画面に理由として表示する英語の文を返す。
#[command]
pub async fn ensure_engines_dir(engine_root: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        require_engine_root(&engine_root)?;
        engines_dir::ensure(Path::new(&engine_root)).map(|dir| dir.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| format!("failed to run the task: {e}"))?
}

/// `<engine_root>/<name>` に、評価関数と定跡のフォルダを作成して、パスを返す。`name` の前後の空白は除去する。
///
/// 作成が途中で失敗したフォルダがある場合は、不足しているフォルダだけを作成する。
///
/// # エラー
///
/// - `InvalidPath`: `engine_root` がフォルダではない
/// - `InvalidNameEmpty` などの名前のエラー: `name` をフォルダの名前に使用できない。`engines` は、
///   大文字と小文字を区別しないで、`InvalidNameReserved` になる
/// - `AlreadyExists`: 作成済みのフォルダがある。または、`eval` か `book` が、リンク先のないシンボリックリンクである
/// - `InvalidType`: `eval` または `book` という名前のファイルがある
#[command]
pub async fn create_profile_dirs(engine_root: String, name: String) -> Result<String, FsError> {
    tokio::task::spawn_blocking(move || {
        require_engine_root(&engine_root)
            .map_err(|e| FsError::new(FsErrorCode::InvalidPath, e).with_path(&engine_root))?;
        let name = validate_new_name(&name)?;
        // macOS の既定のファイルシステム（APFS）は、名前の大文字と小文字を区別しない。
        if name.eq_ignore_ascii_case(ENGINES_DIR) {
            return Err(FsError::new(
                FsErrorCode::InvalidNameReserved,
                format!("{ENGINES_DIR} is reserved for engine binaries"),
            ));
        }
        let path = Path::new(&engine_root).join(name);
        profile::create(&path)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| FsError::new(FsErrorCode::Io, format!("failed to run the task: {e}")))?
}

fn require_engine_root(engine_root: &str) -> Result<(), String> {
    let path = Path::new(engine_root);
    if engine_root.trim().is_empty() {
        Err("engine_root must not be empty".to_owned())
    } else if !path.exists() {
        Err(format!("engine_root does not exist: {engine_root}"))
    } else if !path.is_dir() {
        Err(format!("engine_root is not a directory: {engine_root}"))
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine_files::file_kinds::FsKind;
    use std::{fs, path::PathBuf};
    use test_support::dir::temp_dir;

    struct Base(PathBuf);

    impl Base {
        fn new(folders: &[&str]) -> Self {
            let base = Self(temp_dir("engine-files"));
            for folder in ["root"].iter().chain(folders) {
                fs::create_dir_all(base.0.join(folder)).unwrap();
            }
            base
        }

        fn path(&self, name: &str) -> String {
            self.0.join(name).to_string_lossy().into_owned()
        }

        async fn create(&self, name: &str) -> Result<String, FsErrorCode> {
            create_profile_dirs(self.path("root"), name.to_owned())
                .await
                .map_err(|e| e.code)
        }

        fn names(&self, folder: &str) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(self.0.join(folder))
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for Base {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[tokio::test]
    async fn every_command_refuses_an_engine_root_that_is_not_a_folder() {
        let base = Base::new(&[]);
        fs::write(base.0.join("file"), "").unwrap();
        let (file, gone) = (base.path("file"), base.path("gone"));

        for (root, message) in [
            ("  ".to_owned(), "engine_root must not be empty".to_owned()),
            (gone.clone(), format!("engine_root does not exist: {gone}")),
            (
                file.clone(),
                format!("engine_root is not a directory: {file}"),
            ),
        ] {
            let scanned = scan_engine_root(root.clone()).await;
            assert_eq!(scanned.unwrap_err(), message);
            assert_eq!(ensure_engines_dir(root.clone()).await, Err(message.clone()));
            let refused = create_profile_dirs(root, "p".into()).await.unwrap_err();
            assert!(matches!(refused.code, FsErrorCode::InvalidPath));
            assert_eq!(refused.message, message);
        }
        assert_eq!(base.names("."), ["file", "root"]);
    }

    #[tokio::test]
    async fn a_scan_returns_the_engines_folder_the_engines_and_the_profiles() {
        let base = Base::new(&["root/suisho/eval"]);
        let root = base.path("root");

        let before = scan_engine_root(root.clone()).await.unwrap();
        let engines = ensure_engines_dir(root.clone()).await.unwrap();
        fs::write(Path::new(&engines).join("engine.exe"), b"MZ\x90\x00").unwrap();
        let after = scan_engine_root(root.clone()).await.unwrap();

        assert_eq!(before.engine_root, root);
        assert!(!before.engines_dir.exists);
        assert!(before.engines.is_empty());
        assert!(after.engines_dir.exists);
        assert_eq!(after.engines_dir.kind, FsKind::Dir);
        let entries: Vec<_> = after.engines.iter().map(|e| e.entry.as_str()).collect();
        assert_eq!(entries, ["engine.exe"]);
        for found in [before, after] {
            let names: Vec<_> = found.profiles.into_iter().map(|p| p.name).collect();
            assert_eq!(names, ["suisho"]);
        }
    }

    #[tokio::test]
    async fn a_new_profile_has_both_folders_under_the_trimmed_name() {
        let base = Base::new(&[]);

        let made = base.create(" suisho ").await.unwrap();

        assert_eq!(Path::new(&made), base.0.join("root").join("suisho"));
        assert_eq!(base.names("root"), ["suisho"]);
        assert_eq!(base.names("root/suisho"), ["book", "eval"]);
    }

    #[tokio::test]
    async fn a_name_that_leaves_the_engine_root_or_is_reserved_creates_nothing() {
        let base = Base::new(&[]);

        assert!(base.create("..").await.is_err());
        assert!(matches!(
            base.create("a/b").await,
            Err(FsErrorCode::InvalidNameSeparator)
        ));
        for name in ["engines", "Engines", "ENGINES"] {
            assert!(matches!(
                base.create(name).await,
                Err(FsErrorCode::InvalidNameReserved)
            ));
        }

        assert_eq!(base.names("."), ["root"]);
        assert!(base.names("root").is_empty());
    }

    #[tokio::test]
    async fn a_profile_in_use_is_not_changed() {
        let base = Base::new(&["root/both/eval", "root/both/book", "root/used/eval"]);
        fs::write(base.0.join("root/used/eval/nn.bin"), "").unwrap();

        for name in ["both", "used"] {
            assert!(matches!(
                base.create(name).await,
                Err(FsErrorCode::AlreadyExists)
            ));
        }

        assert_eq!(base.names("root/used"), ["eval"]);
    }

    #[tokio::test]
    async fn a_half_made_profile_is_completed() {
        let base = Base::new(&["root/suisho/eval"]);
        assert!(base.create("suisho").await.is_ok());
        assert_eq!(base.names("root/suisho"), ["book", "eval"]);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_broken_link_in_place_of_a_folder_is_kept_and_reported() {
        let base = Base::new(&["root/suisho"]);
        let link = base.0.join("root/suisho/eval");
        std::os::unix::fs::symlink(base.0.join("gone"), &link).unwrap();
        assert!(matches!(
            base.create("suisho").await,
            Err(FsErrorCode::AlreadyExists)
        ));
        assert!(link.is_symlink());
    }

    #[tokio::test]
    async fn a_file_in_place_of_a_folder_is_reported() {
        let base = Base::new(&["root/suisho"]);
        fs::write(base.0.join("root/suisho/eval"), "").unwrap();
        assert!(matches!(
            base.create("suisho").await,
            Err(FsErrorCode::InvalidType)
        ));
    }
}
