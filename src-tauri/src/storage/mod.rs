//! 名前を付けたバイト列の保存と読み取り。保存する場所、置き換えの手順、圧縮の方法を隠蔽する。
//!
//! 保存した内容を作成し直せるかどうかは、呼び出し側が判断する。

use std::path::PathBuf;

mod codec;
mod disk;
#[cfg(test)]
mod in_memory;

pub use codec::{load, save, Codec, Zstd};
pub use disk::DiskStore;
#[cfg(test)]
pub use in_memory::InMemory;

/// OS のキャッシュのフォルダの `obs-shogi/<area>` に保存する [`DiskStore`] を返す。フォルダは作成しない。
///
/// OS が内容を削除する場合があるので、作成し直せる内容だけを保存する。
///
/// # エラー
///
/// OS のキャッシュのフォルダを取得できない場合に返す。
pub fn app_cache(app: &tauri::AppHandle, area: &str) -> Result<DiskStore, StoreError> {
    use tauri::Manager;
    let app_cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| StoreError::Io(e.to_string()))?;
    Ok(DiskStore::new(cache_root(app_cache_dir, area)))
}

fn cache_root(app_cache_dir: PathBuf, area: &str) -> PathBuf {
    app_cache_dir.join("obs-shogi").join(area)
}

/// 保存または読み取りの失敗。
#[derive(Debug)]
pub enum StoreError {
    /// `key` の値が保存されていない
    NotFound,
    /// 権限、容量などの OS のエラー。値は OS のエラーの文である
    Io(String),
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound => write!(f, "not found"),
            Self::Io(e) => write!(f, "{e}"),
        }
    }
}

/// 名前（`key`）を付けたバイト列の保存先。
///
/// 保存の途中で読み取った場合も、途中までの値を返さない。前の値の全体、新しい値の全体、または
/// [`StoreError::NotFound`] を返す。
pub trait BlobStore {
    /// `key` の値を保存する。保存済みの値は置き換える。
    fn save(&self, key: &str, bytes: &[u8]) -> Result<(), StoreError>;

    /// `key` の値を返す。保存されていない場合は [`StoreError::NotFound`] を返す。
    fn load(&self, key: &str) -> Result<Vec<u8>, StoreError>;

    /// `key` の値を、バックアップを含めて削除する。保存されていない場合も成功する。
    fn delete(&self, key: &str) -> Result<(), StoreError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cache_root_is_under_the_app_name_and_the_area() {
        assert_eq!(
            cache_root(PathBuf::from("/cache"), "index"),
            PathBuf::from("/cache/obs-shogi/index")
        );
    }
}
