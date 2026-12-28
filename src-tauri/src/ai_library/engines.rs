//! エンジンの実行ファイルのフォルダ（`<ai_root>/engines`）。候補を列挙する深さと、除外する項目の規則を隠蔽する。
//!
//! USI はエンジンのファイルの名前を規定していない。このため、名前で候補を限定しない。

use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

use super::dir::{kind_of, FsKind};
use super::is_os_or_tool_file;
use crate::engine::launchable::{self, Inspection, Launchability};

/// エンジンの実行ファイルを保存するフォルダの名前。評価関数と定跡のフォルダの名前には使用できない。
pub const ENGINES_DIR: &str = "engines";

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

/// `engines_dir` の直下と、1階層下のフォルダにある実行ファイルを、`entry` の昇順で返す。
///
/// 起動できない実行ファイルと、読み取れないファイルも、理由（`launchability`）を付けて返す。
/// 種類を確認できない項目（リンク先がないシンボリックリンクなど）は除外する。
///
/// # エラー
///
/// `engines_dir` を開けない場合に、OS のエラーの文を返す。直下の項目を読み取れない場合は、エラーにしない。
pub fn read_all(engines_dir: &Path) -> Result<Vec<EngineCandidate>, String> {
    let mut out = vec![];

    for entry in fs::read_dir(engines_dir).map_err(|e| e.to_string())? {
        let Ok(entry) = entry else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().to_string();
        if is_os_or_tool_file(&name) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };

        if meta.is_dir() {
            read_folder(&name, &path, &mut out);
        } else if meta.is_file() {
            out.extend(candidate(name, path));
        }
    }

    out.sort_by(|a, b| a.entry.cmp(&b.entry));
    Ok(out)
}

fn read_folder(name: &str, path: &Path, out: &mut Vec<EngineCandidate>) {
    let Ok(children) = fs::read_dir(path) else {
        out.push(EngineCandidate {
            entry: format!("{name}/"),
            path: path.to_string_lossy().to_string(),
            kind: FsKind::Dir,
            launchability: Launchability::Unreadable,
        });
        return;
    };
    for child in children.flatten() {
        let child_name = child.file_name().to_string_lossy().to_string();
        if is_os_or_tool_file(&child_name) {
            continue;
        }
        let child_path = child.path();
        if fs::metadata(&child_path).is_ok_and(|m| m.is_file()) {
            out.extend(candidate(format!("{name}/{child_name}"), child_path));
        }
    }
}

fn candidate(entry: String, path: PathBuf) -> Option<EngineCandidate> {
    let Inspection::Program(launchability) = launchable::inspect(&path) else {
        return None;
    };
    Some(EngineCandidate {
        entry,
        kind: kind_of(&path),
        path: path.to_string_lossy().to_string(),
        launchability,
    })
}

/// `ai_root` に `engines/` を作成して、パスを返す。存在する場合は、変更しないでパスを返す。
///
/// # エラー
///
/// 同じ名前のファイルがある場合と、作成に失敗した場合に、英語の文を返す。
pub fn ensure(ai_root: &Path) -> Result<PathBuf, String> {
    let engines_dir = ai_root.join(ENGINES_DIR);
    if engines_dir.exists() {
        if !engines_dir.is_dir() {
            return Err(format!(
                "engines exists but is not a directory: {}",
                engines_dir.display()
            ));
        }
        return Ok(engines_dir);
    }

    fs::create_dir_all(&engines_dir).map_err(|e| e.to_string())?;
    Ok(engines_dir)
}

#[cfg(all(test, unix))]
pub(super) mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use test_support::dir::temp_dir;

    pub(in crate::ai_library) const NATIVE: [u8; 4] = if cfg!(target_os = "macos") {
        [0xcf, 0xfa, 0xed, 0xfe]
    } else {
        [0x7f, b'E', b'L', b'F']
    };

    pub(in crate::ai_library) fn write(path: &Path, head: &[u8], mode: u32) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("作れない");
        }
        let mut bytes = head.to_vec();
        bytes.extend_from_slice(b"rest of the file");
        fs::write(path, bytes).expect("書けない");
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).expect("権限を変えられない");
    }

    fn entries(dir: &Path) -> Vec<String> {
        read_all(dir)
            .expect("列挙できる")
            .into_iter()
            .map(|c| c.entry)
            .collect()
    }

    fn find(dir: &Path, entry: &str) -> EngineCandidate {
        read_all(dir)
            .expect("列挙できる")
            .into_iter()
            .find(|c| c.entry == entry)
            .unwrap_or_else(|| panic!("{entry} が候補に無い"))
    }

    #[test]
    fn a_program_is_listed_whatever_its_name() {
        let dir = temp_dir("engines-any-name");
        for name in ["zermelo-f558898", "YaneuraOu_NNUE-V900", "gikou"] {
            write(&dir.join(name), &NATIVE, 0o755);
        }

        assert_eq!(
            entries(&dir),
            ["YaneuraOu_NNUE-V900", "gikou", "zermelo-f558898"]
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn non_programs_are_not_listed() {
        let dir = temp_dir("engines-non-programs");
        write(&dir.join("nn.bin"), b"\x00\x01\x02\x03", 0o755);
        write(&dir.join("README.txt"), b"read", 0o644);
        write(&dir.join(".DS_Store"), &NATIVE, 0o755);
        write(&dir.join("libomp.dylib"), &NATIVE, 0o755);

        assert!(entries(&dir).is_empty(), "{:?}", entries(&dir));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn programs_that_cannot_start_are_listed_with_the_reason() {
        let dir = temp_dir("engines-reasons");
        write(&dir.join("engine"), &NATIVE, 0o644);
        write(&dir.join("YaneuraOu_AVX2.exe"), b"MZ\x90\x00", 0o644);

        assert_eq!(
            find(&dir, "engine").launchability,
            Launchability::NotExecutable
        );
        assert_eq!(
            find(&dir, "YaneuraOu_AVX2.exe").launchability,
            Launchability::WrongPlatform
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn programs_one_folder_down_are_listed_but_not_deeper() {
        let dir = temp_dir("engines-depth");
        write(&dir.join("suisho5/YaneuraOu-by-gcc"), &NATIVE, 0o755);
        write(&dir.join("suisho5/eval/nn.bin"), b"\x00\x00\x00\x00", 0o644);
        write(&dir.join("tanuki.so.2024/engine"), &NATIVE, 0o755);
        write(&dir.join("pkg/bin/deep-engine"), &NATIVE, 0o755);

        assert_eq!(
            entries(&dir),
            ["suisho5/YaneuraOu-by-gcc", "tanuki.so.2024/engine"]
        );
        let found = find(&dir, "suisho5/YaneuraOu-by-gcc");
        assert!(
            found.path.ends_with("suisho5/YaneuraOu-by-gcc"),
            "{}",
            found.path
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unreadable_folder_is_listed_as_unreadable() {
        let dir = temp_dir("engines-unreadable-folder");
        write(&dir.join("locked/engine"), &NATIVE, 0o755);
        write(&dir.join("other"), &NATIVE, 0o755);
        fs::set_permissions(dir.join("locked"), fs::Permissions::from_mode(0o000))
            .expect("権限を変えられない");
        let readable_anyway = fs::read_dir(dir.join("locked")).is_ok();

        let listed = read_all(&dir).expect("列挙できる");

        let _ = fs::set_permissions(dir.join("locked"), fs::Permissions::from_mode(0o755));
        let _ = fs::remove_dir_all(&dir);
        if readable_anyway {
            return;
        }
        let names: Vec<_> = listed.iter().map(|c| c.entry.as_str()).collect();
        assert_eq!(names, ["locked/", "other"]);
        assert_eq!(listed[0].launchability, Launchability::Unreadable);
        assert!(matches!(listed[0].kind, FsKind::Dir));
    }

    #[test]
    fn symlinks_are_followed_and_broken_ones_are_skipped() {
        let dir = temp_dir("engines-symlink");
        let outside = temp_dir("engines-symlink-target");
        write(&outside.join("real-engine"), &NATIVE, 0o755);
        write(&outside.join("pkg/inner-engine"), &NATIVE, 0o755);

        symlink(outside.join("real-engine"), dir.join("linked")).expect("リンクを作れない");
        symlink(outside.join("pkg"), dir.join("linked-dir")).expect("リンクを作れない");
        symlink(outside.join("missing"), dir.join("broken")).expect("リンクを作れない");

        assert_eq!(entries(&dir), ["linked", "linked-dir/inner-engine"]);
        assert!(matches!(find(&dir, "linked").kind, FsKind::Symlink));
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn ensure_creates_the_folder_only_when_missing() {
        let root = temp_dir("engines-ensure");

        let made = ensure(&root).expect("作れる");
        assert_eq!(made, root.join(ENGINES_DIR));
        assert!(made.is_dir(), "フォルダが無い");
        assert_eq!(ensure(&root).expect("在っても通す"), made);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn ensure_refuses_a_file_in_the_way() {
        let root = temp_dir("engines-ensure-file");
        fs::write(root.join(ENGINES_DIR), "").expect("書けない");

        assert!(ensure(&root).is_err(), "ファイルをフォルダとして返している");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn hidden_files_one_folder_down_are_not_listed() {
        let dir = temp_dir("engines-hidden-child");
        write(&dir.join("suisho5/.engine"), &NATIVE, 0o755);
        write(&dir.join("suisho5/engine"), &NATIVE, 0o755);

        assert_eq!(entries(&dir), ["suisho5/engine"]);
        let _ = fs::remove_dir_all(&dir);
    }
}
