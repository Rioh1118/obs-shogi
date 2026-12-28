//! フォルダの作成と、フォルダと棋譜の削除の Tauri コマンド。

use std::fs;
use std::path::PathBuf;
use tauri::{command, AppHandle, Runtime};

use crate::workspace::guard::{is_project_root, validate_under_root};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{ensure_not_exists, is_kifu_file, validate_new_name};

/// `parent_dir` にフォルダを作成して、パスを返す。`dir_name` の前後の空白は除去する。
///
/// # エラー
///
/// `validate_under_root` と `validate_new_name` のエラーに加えて、
/// `parent_dir` がフォルダではない場合は `NotFound`、同じ名前の項目がある場合は `AlreadyExists` を返す。
#[command]
pub fn create_directory<R: Runtime>(
    app: AppHandle<R>,
    parent_dir: String,
    dir_name: String,
) -> Result<String, FsError> {
    let parent_path = PathBuf::from(&parent_dir);
    validate_under_root(&app, &parent_path)?;

    if !parent_path.exists() || !parent_path.is_dir() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "parent directory does not exist")
                .with_path(parent_dir),
        );
    }

    let dir_name = validate_new_name(&dir_name)?;

    let new_dir_path = parent_path.join(&dir_name);
    validate_under_root(&app, &new_dir_path)?;
    ensure_not_exists(&new_dir_path)?;

    fs::create_dir(&new_dir_path).map_err(FsError::from)?;

    Ok(new_dir_path.to_string_lossy().to_string())
}

/// 棋譜のファイルを削除する。この操作は取り消せない。
///
/// # エラー
///
/// `validate_under_root` のエラーに加えて、存在しない場合は `NotFound`、
/// ファイルではない場合は `InvalidType`、棋譜の拡張子ではない場合は `InvalidExtension` を返す。
#[command]
pub fn delete_file<R: Runtime>(app: AppHandle<R>, file_path: String) -> Result<(), FsError> {
    let path = PathBuf::from(&file_path);
    validate_under_root(&app, &path)?;

    if !path.exists() {
        return Err(FsError::new(FsErrorCode::NotFound, "file does not exist").with_path(file_path));
    }

    if !path.is_file() {
        return Err(FsError::new(FsErrorCode::InvalidType, "path is not a file")
            .with_path(path.to_string_lossy().to_string()));
    }

    if !is_kifu_file(&path) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file")
                .with_path(path.to_string_lossy().to_string()),
        );
    }

    fs::remove_file(path).map_err(FsError::from)
}

/// フォルダを、全部の内容とともに削除する。この操作は取り消せない。
///
/// # エラー
///
/// `validate_under_root` のエラーに加えて、ワークスペースのフォルダの場合は `RootNotDeletable`、
/// 存在しない場合は `NotFound`、フォルダではない場合は `InvalidType` を返す。削除の途中で失敗した場合は、
/// 一部の内容が削除された状態になる。
#[command]
pub async fn delete_directory<R: Runtime>(
    app: AppHandle<R>,
    dir_path: String,
) -> Result<(), FsError> {
    let path = PathBuf::from(&dir_path);
    validate_under_root(&app, &path)?;

    if is_project_root(&app, &path)? {
        return Err(FsError::new(
            FsErrorCode::RootNotDeletable,
            "cannot delete the project root",
        )
        .with_path(dir_path));
    }

    if !path.exists() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "directory does not exist").with_path(dir_path),
        );
    }

    if !path.is_dir() {
        return Err(
            FsError::new(FsErrorCode::InvalidType, "path is not a directory")
                .with_path(path.to_string_lossy().to_string()),
        );
    }

    tauri::async_runtime::spawn_blocking(move || fs::remove_dir_all(path).map_err(FsError::from))
        .await
        .unwrap_or_else(|e| Err(FsError::new(FsErrorCode::Unknown, e.to_string())))
}
