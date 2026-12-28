//! エンジンのフォルダの1回の読み取りの結果。

use serde::Serialize;
use std::path::Path;

use super::engines_dir::{self, DirInfo, EngineCandidate};
use super::profile::{self, ProfileCandidate};

/// エンジンのフォルダを1回読み取った結果。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct EngineFilesIndex {
    pub engine_root: String,

    pub engines_dir: DirInfo,
    pub engines: Vec<EngineCandidate>,

    pub profiles: Vec<ProfileCandidate>,
}

/// `engine_root` のエンジンと、評価関数と定跡のフォルダを読み取る。ファイルを同期で読み取る。
///
/// `engines/` がない場合は、エラーにしないで、`engines_dir.exists` を `false` にする。
///
/// # エラー
///
/// `engine_root` または `engines/` を開けない場合と、`engine_root` の直下の項目を読み取れない場合に、
/// OS のエラーの文を返す。
pub fn read(engine_root: String) -> Result<EngineFilesIndex, String> {
    let root = Path::new(&engine_root);
    Ok(EngineFilesIndex {
        engines_dir: engines_dir::state(root),
        engines: engines_dir::candidates(root)?,
        profiles: profile::candidates(root)?,
        engine_root,
    })
}
