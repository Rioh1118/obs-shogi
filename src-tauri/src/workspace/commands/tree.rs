//! ファイルツリーと、監視の状態を取得する Tauri コマンド。

use std::path::{Path, PathBuf};
use tauri::{command, AppHandle, Manager, Runtime};

use crate::workspace::guard::validate_under_root;
use crate::workspace::tree::walk_from;
use crate::workspace::types::FileTreeNode;
use crate::workspace::watch::{WatchStatus, WorkspaceWatch};
use ::fs::error::{FsError, FsErrorCode};

/// `root_dir` のファイルツリーを返す。返したツリーは、監視が変更を判定する基準になる。
///
/// # エラー
///
/// `validate_under_root` のエラーに加えて、存在しない場合は `NotFound`、
/// フォルダではない場合は `InvalidType` を返す。
#[command]
pub async fn get_file_tree<R: Runtime>(
    app: AppHandle<R>,
    root_dir: String,
) -> Result<FileTreeNode, FsError> {
    let root_path = PathBuf::from(&root_dir);
    validate_under_root(&app, &root_path)?;

    if !root_path.exists() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "directory does not exist").with_path(root_dir),
        );
    }

    if !root_path.is_dir() {
        return Err(
            FsError::new(FsErrorCode::InvalidType, "path is not a directory")
                .with_path(root_path.to_string_lossy().to_string()),
        );
    }

    let walked = {
        let root_path = root_path.clone();
        tauri::async_runtime::spawn_blocking(move || walk_from(&root_path))
            .await
            .unwrap_or_else(|e| Err(FsError::new(FsErrorCode::Unknown, e.to_string())))
    }?;
    app.state::<WorkspaceWatch>()
        .on_tree_returned(&root_path, &walked);
    Ok(walked)
}

/// `root_dir` の監視の状態を返す。
///
/// `root_dir` がワークスペースの外の場合も、エラーにしないで [`WatchStatus::Pending`] を返す。
#[command]
pub async fn workspace_watch_status<R: Runtime>(
    app: AppHandle<R>,
    root_dir: String,
) -> WatchStatus {
    let root_path = Path::new(&root_dir);
    if validate_under_root(&app, root_path).is_err() {
        return WatchStatus::Pending;
    }
    app.state::<WorkspaceWatch>().status(root_path)
}
