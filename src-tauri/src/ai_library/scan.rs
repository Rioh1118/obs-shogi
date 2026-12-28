//! エンジンのフォルダの読み取りの結果の構築。

use serde::Serialize;
use std::path::Path;

use super::dir::{kind_of, FsKind};
use super::engines::{EngineCandidate, ENGINES_DIR};
use super::profile::ProfileCandidate;
use super::{engines, profile};

/// エンジンのフォルダを1回読み取った結果。フィールドの名前は、TypeScript の `AiRootIndex` と一致させる。
#[derive(Debug, Clone, Serialize)]
pub struct AiRootIndex {
    pub ai_root: String,

    pub engines_dir: DirInfo,
    pub engines: Vec<EngineCandidate>,

    pub profiles: Vec<ProfileCandidate>,
}

/// `engines/` の状態。
///
/// `exists` はシンボリックリンクのリンク先で、`kind` はリンクそのもので判定する。
/// フォルダへのリンクは `exists` が `true`、`kind` が `Symlink` になる。
/// リンク先がないリンクは `exists` が `false`、`kind` が `Unknown` になる。
#[derive(Debug, Clone, Serialize)]
pub struct DirInfo {
    pub path: String,
    pub exists: bool,
    pub kind: FsKind,
}

/// `ai_root` のエンジンと、評価関数と定跡のフォルダを読み取る。ファイルを同期で読み取る。
///
/// `engines/` がない場合は、エラーにしないで、`engines_dir.exists` を `false` にする。
///
/// # エラー
///
/// `ai_root` または `engines/` を開けない場合と、`ai_root` の直下の項目を読み取れない場合に、
/// OS のエラーの文を返す。
pub fn index(ai_root: String) -> Result<AiRootIndex, String> {
    let root = Path::new(&ai_root);

    let engines_dir_path = root.join(ENGINES_DIR);
    let engines_dir_exists = engines_dir_path.exists();
    let engines_dir_kind = if engines_dir_exists {
        kind_of(&engines_dir_path)
    } else {
        FsKind::Unknown
    };

    let found = if engines_dir_exists && engines_dir_path.is_dir() {
        engines::read_all(&engines_dir_path)?
    } else {
        vec![]
    };

    let profiles = profile::read_all(root)?;

    Ok(AiRootIndex {
        ai_root,
        engines_dir: DirInfo {
            path: engines_dir_path.to_string_lossy().to_string(),
            exists: engines_dir_exists,
            kind: engines_dir_kind,
        },
        engines: found,
        profiles,
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::ai_library::engines::tests::{write, NATIVE};
    use std::fs;
    use test_support::dir::temp_dir;

    #[test]
    fn engines_and_profiles_are_read_together() {
        let root = temp_dir("ai-scan-both");
        write(&root.join(ENGINES_DIR).join("engine"), &NATIVE, 0o755);
        fs::create_dir_all(root.join("suisho/eval")).expect("作れない");

        let found = index(root.to_string_lossy().to_string()).expect("読める");

        assert!(found.engines_dir.exists);
        assert!(matches!(found.engines_dir.kind, FsKind::Dir));
        let engines: Vec<_> = found.engines.iter().map(|c| c.entry.as_str()).collect();
        assert_eq!(engines, ["engine"]);
        let profiles: Vec<_> = found.profiles.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(profiles, ["suisho"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_missing_engines_folder_is_reported_as_missing() {
        let root = temp_dir("ai-scan-missing");
        fs::create_dir_all(root.join("suisho/eval")).expect("作れない");

        let found = index(root.to_string_lossy().to_string()).expect("読める");

        assert!(!found.engines_dir.exists);
        assert!(matches!(found.engines_dir.kind, FsKind::Unknown));
        assert!(found.engines.is_empty());
        let profiles: Vec<_> = found.profiles.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(profiles, ["suisho"], "評価関数と定跡のフォルダが出ていない");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_broken_link_as_the_engines_folder_is_reported_as_missing() {
        let root = temp_dir("ai-scan-broken");
        std::os::unix::fs::symlink(root.join("gone"), root.join(ENGINES_DIR))
            .expect("リンクを作れない");

        let found = index(root.to_string_lossy().to_string()).expect("読める");

        assert!(!found.engines_dir.exists);
        assert!(matches!(found.engines_dir.kind, FsKind::Unknown));
        let _ = fs::remove_dir_all(&root);
    }
}
