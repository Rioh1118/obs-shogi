//! ファイルマネージャーで開く、キーの割り当てのファイルの場所。

use std::{
    fs, io,
    path::{Path, PathBuf},
};

use super::contents::KEYBINDINGS_FILE;

/// ファイルマネージャーで開く対象。
#[derive(Debug, PartialEq, Eq)]
pub enum Location {
    File(PathBuf),
    Folder(PathBuf),
}

/// キーの割り当てのファイルを返す。ファイルがない場合は `dir` を返す。`dir` もない場合は作成する。
///
/// # エラー
///
/// `dir` を作成できない場合に返す。
pub fn location_in(dir: &Path) -> io::Result<Location> {
    let file = dir.join(KEYBINDINGS_FILE);
    // `tauri_plugin_opener::reveal_item_in_dir` は、パスを解決してから使用するので、ファイルがない場合は失敗する。
    if file.is_file() {
        return Ok(Location::File(file));
    }
    fs::create_dir_all(dir)?;
    Ok(Location::Folder(dir.to_path_buf()))
}
