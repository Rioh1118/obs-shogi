//! エンジンの実行ファイルのフォルダ（`<engine_root>/engines`）。候補を列挙する深さと、除外する項目の規則を隠蔽する。
//!
//! USI はエンジンのファイルの名前を規定していない。このため、名前で候補を限定しない。

use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use super::file_kinds::{is_os_or_tool_file, FsKind};
use crate::engine::launchable::{self, Inspection, Launchability};

/// エンジンの実行ファイルを保存するフォルダの名前。評価関数と定跡のフォルダの名前には使用できない。
pub const ENGINES_DIR: &str = "engines";

/// `engines/` の状態。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct DirInfo {
    pub path: String,
    /// 項目があるかどうか。リンク先がないシンボリックリンクも `true` になる。
    pub exists: bool,
    /// フォルダへのシンボリックリンクは `Dir`、他のシンボリックリンクは `Symlink` になる。
    pub kind: FsKind,
}

/// `engines/` にある、エンジンの1つの候補。
///
/// 開けないフォルダも、1つの候補として表す。この場合は `kind` が `Dir`、`launchability` が `Unreadable` になる。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct EngineCandidate {
    /// `engines/` からの相対パス。区切りは、全部の OS で `/` である。開けないフォルダの場合は、末尾が `/` になる。
    pub entry: String,
    pub path: String,
    /// 項目の種類。シンボリックリンクの場合は、リンク先の種類ではなく `Symlink` になる。
    pub kind: FsKind,
    pub launchability: Launchability,
}

/// `engine_root` の `engines/` の状態を返す。
pub fn state(engine_root: &Path) -> DirInfo {
    let path = engine_root.join(ENGINES_DIR);
    let kind = if path.is_dir() {
        FsKind::Dir
    } else {
        FsKind::of(&path)
    };
    DirInfo {
        exists: fs::symlink_metadata(&path).is_ok(),
        kind,
        path: path.to_string_lossy().into_owned(),
    }
}

/// `engines/` を作成して、パスを返す。フォルダがある場合は、変更しないでパスを返す。
///
/// # エラー
///
/// 同じ名前の、フォルダではない項目がある場合と、作成に失敗した場合に、英語の文を返す。
pub fn ensure(engine_root: &Path) -> Result<PathBuf, String> {
    let path = engine_root.join(ENGINES_DIR);
    if path.is_dir() {
        return Ok(path);
    }
    if fs::symlink_metadata(&path).is_ok() {
        return Err(format!(
            "engines exists but is not a directory: {}",
            path.display()
        ));
    }
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// `engines/` の直下と、1階層下のフォルダにある実行ファイルを、`entry` の昇順で返す。`engines/` が
/// フォルダではない場合は、空の一覧を返す。
///
/// 起動できない実行ファイルと、読み取れないファイルも、理由（`launchability`）を付けて返す。
/// リンク先がないシンボリックリンクなど、種類を確認できない項目は除外する。
///
/// # エラー
///
/// `engines/` を開けない場合に、OS のエラーの文を返す。直下の項目を読み取れない場合は、エラーにしない。
pub fn candidates(engine_root: &Path) -> Result<Vec<EngineCandidate>, String> {
    let engines_dir = engine_root.join(ENGINES_DIR);
    if !engines_dir.is_dir() {
        return Ok(Vec::new());
    }

    let mut found = Vec::new();
    for (name, path) in visible_entries(&engines_dir).map_err(|e| e.to_string())? {
        if !path.is_dir() {
            found.extend(program(name, &path));
            continue;
        }
        match visible_entries(&path) {
            Ok(children) => found.extend(
                children
                    .into_iter()
                    .filter_map(|(child, path)| program(format!("{name}/{child}"), &path)),
            ),
            Err(_) => found.push(EngineCandidate {
                entry: format!("{name}/"),
                path: path.to_string_lossy().into_owned(),
                kind: FsKind::Dir,
                launchability: Launchability::Unreadable,
            }),
        }
    }
    found.sort_by(|a, b| a.entry.cmp(&b.entry));
    Ok(found)
}

fn visible_entries(dir: &Path) -> io::Result<Vec<(String, PathBuf)>> {
    let entries = fs::read_dir(dir)?.flatten().map(|entry| {
        let name = entry.file_name().to_string_lossy().into_owned();
        (name, entry.path())
    });
    Ok(entries
        .filter(|(name, _)| !is_os_or_tool_file(name))
        .collect())
}

fn program(entry: String, path: &Path) -> Option<EngineCandidate> {
    if !path.is_file() {
        return None;
    }
    match launchable::inspect(path) {
        Inspection::Program(launchability) => Some(EngineCandidate {
            entry,
            path: path.to_string_lossy().into_owned(),
            kind: FsKind::of(path),
            launchability,
        }),
        _ => None,
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use test_support::dir::temp_dir;

    const PROGRAM: &[u8] = if cfg!(target_os = "macos") {
        &[0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]
    } else {
        b"\x7fELF0000"
    };
    const WINDOWS_PROGRAM: &[u8] = b"MZ\x90\x000000";

    struct Root(PathBuf);

    impl Root {
        fn new() -> Self {
            Self(temp_dir("engines-dir"))
        }

        fn put(&self, name: &str, content: &[u8], mode: u32) -> PathBuf {
            let path = self.0.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, content).unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(mode)).unwrap();
            path
        }

        fn program(&self, name: &str) -> PathBuf {
            self.put(name, PROGRAM, 0o755)
        }

        fn link(&self, target: &str, name: &str) {
            symlink(self.0.join(target), self.0.join(name)).unwrap();
        }

        fn listed(&self) -> Vec<(String, FsKind, Launchability)> {
            candidates(&self.0)
                .unwrap()
                .into_iter()
                .map(|c| (c.entry, c.kind, c.launchability))
                .collect()
        }

        fn entries(&self) -> Vec<String> {
            self.listed().into_iter().map(|(entry, ..)| entry).collect()
        }

        fn state(&self) -> (bool, FsKind) {
            let found = state(&self.0);
            assert_eq!(Path::new(&found.path), self.0.join(ENGINES_DIR));
            (found.exists, found.kind)
        }
    }

    impl Drop for Root {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn programs_are_listed_by_name_and_other_files_are_not() {
        let root = Root::new();
        for name in ["zermelo-f558898", "gikou", "YaneuraOu_NNUE-V900"] {
            root.program(&format!("engines/{name}"));
        }
        root.put("engines/nn.bin", &[0, 1, 2, 3], 0o755);
        root.put("engines/README.txt", b"read me", 0o644);
        root.program("engines/.DS_Store");
        root.program("engines/libomp.dylib");

        assert_eq!(
            root.entries(),
            ["YaneuraOu_NNUE-V900", "gikou", "zermelo-f558898"]
        );
        assert_eq!(
            Path::new(&candidates(&root.0).unwrap()[1].path),
            root.0.join("engines/gikou")
        );
    }

    #[test]
    fn a_program_that_cannot_start_is_listed_with_the_reason() {
        let root = Root::new();
        root.put("engines/a", PROGRAM, 0o644);
        root.put("engines/b.exe", WINDOWS_PROGRAM, 0o644);

        assert_eq!(
            root.listed(),
            [
                ("a".into(), FsKind::File, Launchability::NotExecutable),
                ("b.exe".into(), FsKind::File, Launchability::WrongPlatform),
            ]
        );
    }

    #[test]
    fn only_one_folder_level_is_searched_and_hidden_files_are_skipped() {
        let root = Root::new();
        root.program("engines/tanuki.2024/engine");
        root.program("engines/tanuki.2024/.engine");
        root.program("engines/package/bin/engine");

        assert_eq!(root.entries(), ["tanuki.2024/engine"]);
    }

    #[test]
    fn a_folder_that_cannot_be_opened_is_listed_as_unreadable() {
        let root = Root::new();
        root.program("engines/other");
        root.program("engines/locked/engine");
        let locked = root.0.join("engines/locked");
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
        let opened_anyway = fs::read_dir(&locked).is_ok();
        let listed = root.listed();
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();

        // root ユーザーは、権限に関係なくフォルダを開ける。
        if !opened_anyway {
            assert_eq!(
                listed[0],
                ("locked/".into(), FsKind::Dir, Launchability::Unreadable)
            );
            assert_eq!(listed[1].0, "other");
        }
    }

    #[test]
    fn links_are_followed_and_broken_links_are_skipped() {
        let root = Root::new();
        root.program("elsewhere/real");
        root.program("elsewhere/package/inner");
        fs::create_dir(root.0.join("engines")).unwrap();
        root.link("elsewhere/real", "engines/linked");
        root.link("elsewhere/package", "engines/linked-dir");
        root.link("gone", "engines/broken");

        let kinds: Vec<_> = root.listed().into_iter().map(|(e, k, _)| (e, k)).collect();
        assert_eq!(
            kinds,
            [
                ("linked".into(), FsKind::Symlink),
                ("linked-dir/inner".into(), FsKind::File),
            ]
        );
    }

    #[test]
    fn a_link_to_a_folder_is_the_engines_folder() {
        let root = Root::new();
        root.program("elsewhere/engine");
        root.link("elsewhere", "engines");

        assert_eq!(root.state(), (true, FsKind::Dir));
        assert_eq!(root.entries(), ["engine"]);
        assert_eq!(ensure(&root.0), Ok(root.0.join("engines")));
    }

    #[test]
    fn anything_else_named_engines_is_reported_and_not_replaced() {
        let broken = Root::new();
        broken.link("gone", "engines");
        let to_file = Root::new();
        to_file.program("program");
        to_file.link("program", "engines");
        let file = Root::new();
        file.put("engines", b"", 0o644);

        for (root, kind) in [
            (broken, FsKind::Symlink),
            (to_file, FsKind::Symlink),
            (file, FsKind::File),
        ] {
            assert_eq!(root.state(), (true, kind));
            assert!(root.entries().is_empty());
            let error = ensure(&root.0).unwrap_err();
            assert!(
                error.starts_with("engines exists but is not a directory: "),
                "{error}"
            );
            assert_eq!(root.state(), (true, kind));
        }
    }

    #[test]
    fn a_missing_engines_folder_is_reported_and_created_once() {
        let root = Root::new();
        assert_eq!(root.state(), (false, FsKind::Unknown));
        assert!(root.entries().is_empty());

        let made = ensure(&root.0).unwrap();
        root.program("engines/kept");

        assert_eq!(made, root.0.join("engines"));
        assert_eq!(ensure(&root.0), Ok(made));
        assert_eq!(root.state(), (true, FsKind::Dir));
        assert_eq!(root.entries(), ["kept"]);
    }
}
