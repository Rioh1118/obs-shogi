//! 棋譜とフォルダの名前の変更と移動の Tauri コマンド。

use std::fs;
use std::path::PathBuf;
use tauri::{command, AppHandle, Runtime};

use crate::workspace::guard::{is_project_root, validate_under_root};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{
    ensure_not_exists, ensure_same_extension, is_kifu_file, is_move_into_itself, validate_new_name,
};

/// 棋譜の名前を変更して、新しいパスを返す。
///
/// # エラー
///
/// `validate_under_root` と `validate_new_name` のエラーに加えて、次のエラーを返す。
///
/// - `NotFound`: `file_path` が存在しない
/// - `InvalidType`: `file_path` がファイルではない
/// - `InvalidExtension`: 変更の前または後の名前が、棋譜の拡張子ではない
/// - `ExtensionChanged`: 拡張子を変更する名前である
/// - `AlreadyExists`: 同じ名前の項目がある
#[command]
pub fn rename_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    file_path: String,
    new_file_name: String,
) -> Result<String, FsError> {
    let src = PathBuf::from(&file_path);

    validate_under_root(&app, &src)?;
    if !src.exists() {
        return Err(FsError::new(FsErrorCode::NotFound, "file does not exist").with_path(file_path));
    }
    if !src.is_file() {
        return Err(FsError::new(FsErrorCode::InvalidType, "path is not a file")
            .with_path(src.to_string_lossy().to_string()));
    }
    if !is_kifu_file(&src) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file")
                .with_path(src.to_string_lossy().to_string()),
        );
    }

    let new_file_name = validate_new_name(&new_file_name)?;

    let parent = src.parent().ok_or_else(|| {
        FsError::new(FsErrorCode::InvalidPath, "cannot resolve parent directory")
            .with_path(src.to_string_lossy().to_string())
    })?;
    let dest = parent.join(&new_file_name);

    if !is_kifu_file(&dest) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file extension")
                .with_path(dest.to_string_lossy().to_string()),
        );
    }
    ensure_same_extension(&src, &dest)?;

    validate_under_root(&app, &dest)?;
    ensure_not_exists(&dest)?;

    fs::rename(&src, &dest).map_err(FsError::from)?;
    Ok(dest.to_string_lossy().to_string())
}

/// 棋譜を `dest_dir` に移動して、新しいパスを返す。`new_file_name` を指定した場合は、名前も変更する。
///
/// # エラー
///
/// `rename_kifu_file` のエラーに加えて、`dest_dir` がフォルダではない場合に `InvalidDestination` を返す。
#[command]
pub fn mv_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    file_path: String,
    dest_dir: String,
    new_file_name: Option<String>,
) -> Result<String, FsError> {
    let src = PathBuf::from(&file_path);

    validate_under_root(&app, &src)?;
    if !src.exists() {
        return Err(FsError::new(FsErrorCode::NotFound, "file does not exist").with_path(file_path));
    }
    if !src.is_file() {
        return Err(FsError::new(FsErrorCode::InvalidType, "path is not a file")
            .with_path(src.to_string_lossy().to_string()));
    }
    if !is_kifu_file(&src) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file")
                .with_path(src.to_string_lossy().to_string()),
        );
    }

    let dest_dir = PathBuf::from(&dest_dir);
    validate_under_root(&app, &dest_dir)?;
    if !dest_dir.exists() || !dest_dir.is_dir() {
        return Err(FsError::new(
            FsErrorCode::InvalidDestination,
            "destination directory does not exist",
        )
        .with_path(dest_dir.to_string_lossy().to_string()));
    }

    let name = match new_file_name {
        Some(n) => validate_new_name(&n)?,
        None => src
            .file_name()
            .ok_or_else(|| FsError::new(FsErrorCode::InvalidPath, "cannot resolve file name"))?
            .to_string_lossy()
            .to_string(),
    };

    let dest = dest_dir.join(&name);

    if !is_kifu_file(&dest) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file extension")
                .with_path(dest.to_string_lossy().to_string()),
        );
    }
    ensure_same_extension(&src, &dest)?;

    validate_under_root(&app, &dest)?;
    ensure_not_exists(&dest)?;
    fs::rename(&src, &dest).map_err(FsError::from)?;
    Ok(dest.to_string_lossy().to_string())
}

/// フォルダの名前を変更して、新しいパスを返す。ワークスペースのフォルダの名前も変更できる。
///
/// ワークスペースのフォルダの名前を変更した場合も、設定の `root_dir` は変更しない。この場合は、変更後のパスを
/// `validate_under_root` で検査しない。変更後のパスは、`root_dir` の外になるためである。
///
/// # エラー
///
/// `validate_under_root` と `validate_new_name` のエラーに加えて、存在しない場合は `NotFound`、
/// フォルダではない場合は `InvalidType`、同じ名前の項目がある場合は `AlreadyExists` を返す。
#[command]
pub fn rename_directory<R: Runtime>(
    app: AppHandle<R>,
    dir_path: String,
    new_dir_name: String,
) -> Result<String, FsError> {
    let src = PathBuf::from(&dir_path);

    validate_under_root(&app, &src)?;
    if !src.exists() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "directory does not exist").with_path(dir_path),
        );
    }
    if !src.is_dir() {
        return Err(
            FsError::new(FsErrorCode::InvalidType, "path is not a directory")
                .with_path(src.to_string_lossy().to_string()),
        );
    }

    let new_dir_name = validate_new_name(&new_dir_name)?;

    let parent = src.parent().ok_or_else(|| {
        FsError::new(FsErrorCode::InvalidPath, "cannot resolve parent directory")
            .with_path(src.to_string_lossy().to_string())
    })?;
    let dest = parent.join(&new_dir_name);

    if !is_project_root(&app, &src)? {
        validate_under_root(&app, &dest)?;
    }
    ensure_not_exists(&dest)?;

    fs::rename(&src, &dest).map_err(FsError::from)?;
    Ok(dest.to_string_lossy().to_string())
}

/// フォルダを `dest_parent_dir` に移動して、新しいパスを返す。`new_dir_name` を指定した場合は、名前も変更する。
///
/// # エラー
///
/// `rename_directory` のエラーに加えて、`dest_parent_dir` がフォルダではない場合と、
/// 移動先が移動するフォルダの中である場合に `InvalidDestination` を返す。
#[command]
pub fn mv_directory<R: Runtime>(
    app: AppHandle<R>,
    dir_path: String,
    dest_parent_dir: String,
    new_dir_name: Option<String>,
) -> Result<String, FsError> {
    let src = PathBuf::from(&dir_path);

    validate_under_root(&app, &src)?;
    if !src.exists() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "directory does not exist").with_path(dir_path),
        );
    }
    if !src.is_dir() {
        return Err(
            FsError::new(FsErrorCode::InvalidType, "path is not a directory")
                .with_path(src.to_string_lossy().to_string()),
        );
    }

    let dest_parent = PathBuf::from(&dest_parent_dir);
    validate_under_root(&app, &dest_parent)?;
    if !dest_parent.exists() || !dest_parent.is_dir() {
        return Err(FsError::new(
            FsErrorCode::InvalidDestination,
            "destination directory does not exist",
        )
        .with_path(dest_parent.to_string_lossy().to_string()));
    }

    let name = match new_dir_name {
        Some(n) => validate_new_name(&n)?,
        None => src
            .file_name()
            .ok_or_else(|| FsError::new(FsErrorCode::InvalidPath, "cannot resolve directory name"))?
            .to_string_lossy()
            .to_string(),
    };

    let dest = dest_parent.join(&name);

    validate_under_root(&app, &dest)?;
    if is_move_into_itself(&src, &dest)? {
        return Err(FsError::new(
            FsErrorCode::InvalidDestination,
            "cannot move a directory into itself",
        )
        .with_path(dest.to_string_lossy().to_string()));
    }
    ensure_not_exists(&dest)?;

    fs::rename(&src, &dest).map_err(FsError::from)?;
    Ok(dest.to_string_lossy().to_string())
}
