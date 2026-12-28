//! 棋譜の読み取り、作成、インポート、保存の Tauri コマンド。

use std::path::PathBuf;
use tauri::{command, AppHandle, Runtime};

use oxshogi::Jkf;

use crate::workspace::guard::validate_under_root;
use crate::workspace::record::{
    export_for_extension, export_new_kifu, read_text_portable, write_new_file,
};
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{is_kifu_file, validate_basename, validate_new_name, writes_into_kifu_file};
use ::fs::write::atomic_write;

/// 棋譜のファイルの内容を、UTF-8 の文字列で返す。
///
/// # エラー
///
/// `validate_under_root` のエラーに加えて、存在しない場合は `NotFound`、
/// ファイルではない場合は `InvalidType`、棋譜の拡張子ではない場合は `InvalidExtension`、
/// 文字コードを判定できない場合は `KifuParseFailed` を返す。
#[command]
pub fn read_file<R: Runtime>(app: AppHandle<R>, file_path: String) -> Result<String, FsError> {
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

    read_text_portable(&path)
}

/// `parent_dir` に新しい棋譜を作成して、パスを返す。
///
/// `jkf_data` を正規化してから、`file_name` の拡張子の形式で書き込む。`file_name` の前後の空白は除去する。
///
/// # エラー
///
/// `validate_under_root` と `validate_new_name` のエラーに加えて、
/// `parent_dir` がフォルダではない場合は `NotFound`、棋譜の拡張子ではない場合は `InvalidExtension`、
/// 変換に失敗した場合は `KifuConversionFailed`、同じ名前の項目がある場合は `AlreadyExists` を返す。
#[command]
pub fn create_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    parent_dir: String,
    file_name: String,
    mut jkf_data: Jkf,
) -> Result<String, FsError> {
    let parent_path = PathBuf::from(&parent_dir);
    validate_under_root(&app, &parent_path)?;

    if !parent_path.exists() || !parent_path.is_dir() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "parent directory does not exist")
                .with_path(parent_dir),
        );
    }

    let file_name = validate_new_name(&file_name)?;

    let file_path = parent_path.join(&file_name);

    if !is_kifu_file(&file_path) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file extension")
                .with_path(file_path.to_string_lossy().to_string()),
        );
    }

    validate_under_root(&app, &file_path)?;

    let content = export_new_kifu(&mut jkf_data, &file_path)?;

    write_new_file(&file_path, &content)?;

    Ok(file_path.to_string_lossy().to_string())
}

/// `parent_dir` に、インポートした棋譜のファイルを作成して、パスを返す。
///
/// `create_kifu_file` と異なり、`jkf_data` を正規化しない。
///
/// # エラー
///
/// `create_kifu_file` と同じエラーを返す。
#[command]
pub fn import_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    parent_dir: String,
    file_name: String,
    jkf_data: Jkf,
) -> Result<String, FsError> {
    let parent_path = PathBuf::from(&parent_dir);
    validate_under_root(&app, &parent_path)?;

    if !parent_path.exists() || !parent_path.is_dir() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "parent directory does not exist")
                .with_path(parent_dir),
        );
    }

    let file_name = validate_new_name(&file_name)?;

    let file_path = parent_path.join(&file_name);

    if !is_kifu_file(&file_path) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file extension")
                .with_path(file_path.to_string_lossy().to_string()),
        );
    }

    validate_under_root(&app, &file_path)?;

    let content = export_for_extension(&jkf_data, &file_path)?;

    write_new_file(&file_path, &content)?;

    Ok(file_path.to_string_lossy().to_string())
}

/// `parent_dir` の `file_name` のファイルに、変換済みの `content` を書き込んで、パスを返す。
/// 存在するファイルは置き換える。
///
/// 書き込みに失敗した場合は、存在するファイルを変更しない。
///
/// # エラー
///
/// `validate_under_root` と `validate_basename` のエラーに加えて、
/// `parent_dir` がフォルダではない場合は `NotFound`、ファイルまたはシンボリックリンクのリンク先が
/// 棋譜の拡張子ではない場合は `InvalidExtension` を返す。
#[command]
pub fn save_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    parent_dir: String,
    file_name: String,
    content: String,
) -> Result<String, FsError> {
    let parent_path = PathBuf::from(&parent_dir);
    validate_under_root(&app, &parent_path)?;

    if !parent_path.exists() || !parent_path.is_dir() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "parent directory does not exist")
                .with_path(parent_dir),
        );
    }

    let file_name = validate_basename(&file_name)?;
    let file_path = parent_path.join(&file_name);

    if !writes_into_kifu_file(&file_path) {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file extension")
                .with_path(file_path.to_string_lossy().to_string()),
        );
    }

    validate_under_root(&app, &file_path)?;

    atomic_write(&file_path, content.as_bytes()).map_err(FsError::from)?;

    Ok(file_path.to_string_lossy().to_string())
}
