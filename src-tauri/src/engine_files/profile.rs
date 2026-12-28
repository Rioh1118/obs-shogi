//! 評価関数と定跡のフォルダ（`<engine_root>/<名前>/{eval,book}`）。作成済みであるかどうかの判定と、
//! `eval_options.txt` の形式を隠蔽する。

use serde::Serialize;
use std::{fs, path::Path};

use ::fs::error::{FsError, FsErrorCode};

use super::engines_dir::ENGINES_DIR;
use super::file_kinds::{FileUse, FsKind, EVAL_OPTIONS_FILE};
use crate::engine::eval_type::read_eval_type;

const MAX_EVAL_OPTIONS_BYTES: u64 = 64 * 1024;

const MAX_FILES_PER_DIR: usize = 200;

/// `eval/` または `book/` の直下にある、選択できる1つのファイル。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct FileCandidate {
    pub entry: String,
    pub path: String,
    /// `File`、またはファイルへの `Symlink`。
    pub kind: FsKind,
    /// 評価関数の型（例: `HalfKA2 1024x2`）。`book/` のファイルの場合と、型を読み取れない場合は `None` になる。
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub eval_type: Option<String>,
}

/// `eval_options.txt` の1行に記載されたオプション。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct EvalOption {
    pub name: String,
    pub value: String,
}

/// 1つの評価関数と定跡のフォルダ。`eval/` と `book/` の少なくとも片方がある。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct ProfileCandidate {
    pub name: String,
    pub path: String,

    pub has_eval_dir: bool,
    pub has_book_dir: bool,

    /// `eval/` の直下のファイル。評価関数ではない名前または拡張子のファイルを除外する。
    pub eval_files: Vec<FileCandidate>,
    /// `eval/eval_options.txt` に記載されたオプション。ファイルがない場合と、読み取れない場合は、
    /// 空になる。エンジンは、この値で、受信した値を上書きする。
    pub eval_options: Vec<EvalOption>,
    /// `eval_options.txt` が、`eval/` になく、フォルダの直下にある場合に `true` になる。エンジンは、
    /// このファイルを読み込まない。
    pub eval_options_outside_eval: bool,
    pub book_files: Vec<FileCandidate>,
}

/// `engine_root` の直下の、評価関数と定跡のフォルダを、名前の昇順で返す。
///
/// `eval/` と `book/` のどちらもないフォルダと、`engines` という名前のフォルダは除外する。
/// `eval/` と `book/` から読み取る項目は、それぞれ `MAX_FILES_PER_DIR` 件までである。
///
/// # エラー
///
/// `engine_root` を開けない場合と、直下の項目を読み取れない場合に、OS のエラーの文を返す。
pub fn candidates(engine_root: &Path) -> Result<Vec<ProfileCandidate>, String> {
    let mut found = Vec::new();
    for entry in fs::read_dir(engine_root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name != ENGINES_DIR {
            found.extend(read(name, &entry.path()));
        }
    }
    found.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(found)
}

fn read(name: String, path: &Path) -> Option<ProfileCandidate> {
    let has = |file_use: FileUse| path.join(file_use.folder()).is_dir();
    let (has_eval_dir, has_book_dir) = (has(FileUse::Eval), has(FileUse::Book));
    if !has_eval_dir && !has_book_dir {
        return None;
    }

    let options_in_eval = path.join(FileUse::Eval.folder()).join(EVAL_OPTIONS_FILE);
    let mut eval_files = files(path, FileUse::Eval);
    for file in &mut eval_files {
        file.eval_type = read_eval_type(Path::new(&file.path));
    }
    Some(ProfileCandidate {
        name,
        path: path.to_string_lossy().into_owned(),
        has_eval_dir,
        has_book_dir,
        eval_files,
        eval_options: read_eval_options(&options_in_eval),
        eval_options_outside_eval: !options_in_eval.is_file()
            && path.join(EVAL_OPTIONS_FILE).is_file(),
        book_files: files(path, FileUse::Book),
    })
}

fn files(profile: &Path, file_use: FileUse) -> Vec<FileCandidate> {
    let Ok(entries) = fs::read_dir(profile.join(file_use.folder())) else {
        return Vec::new();
    };
    let mut found: Vec<_> = entries
        .take(MAX_FILES_PER_DIR)
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = entry.path();
            (file_use.accepts(&name) && path.is_file()).then(|| FileCandidate {
                entry: name,
                kind: FsKind::of(&path),
                path: path.to_string_lossy().into_owned(),
                eval_type: None,
            })
        })
        .collect();
    found.sort_by(|a, b| a.entry.cmp(&b.entry));
    found
}

fn read_eval_options(file: &Path) -> Vec<EvalOption> {
    let readable = fs::metadata(file)
        .is_ok_and(|found| found.is_file() && found.len() <= MAX_EVAL_OPTIONS_BYTES);
    if !readable {
        return Vec::new();
    }
    let text = fs::read(file).unwrap_or_default();
    String::from_utf8_lossy(&text)
        .lines()
        .filter_map(eval_option)
        .collect()
}

fn eval_option(line: &str) -> Option<EvalOption> {
    let line = line.trim();
    if line.starts_with('#') || line.starts_with("//") {
        return None;
    }
    let (name, value) = line.split_once(char::is_whitespace)?;
    Some(EvalOption {
        name: name.to_owned(),
        value: value.trim_start().to_owned(),
    })
}

/// `profile` に `eval/` と `book/` を作成する。`profile` がない場合は、`profile` も作成する。
///
/// 作成が途中で失敗して、片方の空のフォルダだけがある場合は、不足しているフォルダを作成する。
///
/// # エラー
///
/// - `AlreadyExists`: `eval/` と `book/` の両方がある。または、片方に項目がある。
///   `eval` または `book` が、リンク先のないシンボリックリンクである場合も該当する
/// - `InvalidType`: `eval` または `book` という名前のファイルがある
/// - OS のエラーを変換した種類: 作成に失敗した
pub fn create(profile: &Path) -> Result<(), FsError> {
    let folders = FileUse::ALL.map(|file_use| profile.join(file_use.folder()));
    let in_use = |dir: &Path| fs::read_dir(dir).is_ok_and(|mut entries| entries.next().is_some());
    if folders.iter().all(|dir| dir.is_dir()) || folders.iter().any(|dir| in_use(dir)) {
        return Err(failure(
            FsErrorCode::AlreadyExists,
            "profile already exists",
            profile,
        ));
    }

    for dir in &folders {
        if dir.exists() && !dir.is_dir() {
            return Err(failure(
                FsErrorCode::InvalidType,
                "a file blocks the profile directory",
                dir,
            ));
        }
        fs::create_dir_all(dir)
            .map_err(|e| FsError::from(e).with_path(dir.to_string_lossy().into_owned()))?;
    }
    Ok(())
}

fn failure(code: FsErrorCode, message: &str, path: &Path) -> FsError {
    FsError::new(code, message).with_path(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use test_support::dir::temp_dir;

    struct Root(PathBuf);

    impl Root {
        fn new(folders: &[&str], files: &[&str]) -> Self {
            let root = Self(temp_dir("profile"));
            for folder in folders {
                fs::create_dir_all(root.0.join(folder)).unwrap();
            }
            for file in files {
                root.put(file, b"");
            }
            root
        }

        fn put(&self, name: &str, content: &[u8]) {
            let path = self.0.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, content).unwrap();
        }

        fn only(&self) -> ProfileCandidate {
            let mut found = candidates(&self.0).unwrap();
            assert_eq!(found.len(), 1);
            found.remove(0)
        }
    }

    impl Drop for Root {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn entries(files: &[FileCandidate]) -> Vec<&str> {
        files.iter().map(|file| file.entry.as_str()).collect()
    }

    #[test]
    fn a_folder_with_eval_or_book_is_a_profile() {
        let root = Root::new(
            &[
                "b/eval",
                "a/book",
                "c/eval",
                "c/book",
                "engines/eval",
                "other/bin",
            ],
            &["file.txt"],
        );

        let found: Vec<_> = candidates(&root.0)
            .unwrap()
            .into_iter()
            .map(|p| (p.name, p.has_eval_dir, p.has_book_dir))
            .collect();

        assert_eq!(
            found,
            [
                ("a".to_owned(), false, true),
                ("b".to_owned(), true, false),
                ("c".to_owned(), true, true),
            ]
        );
    }

    #[test]
    fn a_folder_named_engines_in_another_case_is_a_profile() {
        let root = Root::new(&["Engines/eval"], &[]);
        assert_eq!(root.only().name, "Engines");
    }

    #[test]
    fn files_are_listed_by_name_for_each_use() {
        let root = Root::new(
            &["p/eval/sub", "p/book/folder.db"],
            &[
                "p/eval/nn.bin",
                "p/eval/model.onnx",
                "p/eval/readme.txt",
                "p/eval/Thumbs.db",
                "p/book/user.db",
                "p/book/JOSEKI.YBB",
                "p/book/notes.txt",
                "p/book/._user.db",
            ],
        );

        let found = root.only();

        assert_eq!(entries(&found.eval_files), ["model.onnx", "nn.bin"]);
        assert_eq!(entries(&found.book_files), ["JOSEKI.YBB", "user.db"]);
        assert!(found.eval_files.iter().all(|f| f.kind == FsKind::File));
        assert_eq!(
            Path::new(&found.book_files[1].path),
            root.0.join("p").join("book").join("user.db")
        );
    }

    #[test]
    fn the_type_is_read_for_an_eval_and_not_for_a_book() {
        let arch = b"Features=HalfKA2(Friend)[73305->1024x2],Network=x";
        let mut nnue = [0u8; 8].to_vec();
        nnue.extend((arch.len() as u32).to_le_bytes());
        nnue.extend(arch);
        let root = Root::new(&[], &["p/eval/unknown.bin"]);
        root.put("p/eval/nn.bin", &nnue);
        root.put("p/book/user.db", &nnue);

        let found = root.only();

        let types: Vec<_> = found
            .eval_files
            .iter()
            .map(|f| f.eval_type.as_deref())
            .collect();
        assert_eq!(types, [Some("HalfKA2 1024x2"), None]);
        assert_eq!(found.book_files[0].eval_type, None);
    }

    #[cfg(unix)]
    #[test]
    fn only_links_to_files_are_listed() {
        let root = Root::new(&["p/eval", "p/book", "elsewhere/dir"], &["elsewhere/file"]);
        for (folder, extension) in [("eval", "bin"), ("book", "db")] {
            for (target, name) in [("file", "file"), ("dir", "dir"), ("gone", "broken")] {
                std::os::unix::fs::symlink(
                    root.0.join("elsewhere").join(target),
                    root.0.join(format!("p/{folder}/{name}.{extension}")),
                )
                .unwrap();
            }
        }

        let found = root.only();

        assert_eq!(entries(&found.eval_files), ["file.bin"]);
        assert_eq!(entries(&found.book_files), ["file.db"]);
        assert_eq!(found.eval_files[0].kind, FsKind::Symlink);
    }

    #[test]
    fn at_most_the_limit_of_entries_is_read() {
        let names: Vec<_> = (0..MAX_FILES_PER_DIR + 1)
            .map(|n| format!("p/book/{n}.db"))
            .collect();
        let names: Vec<_> = names.iter().map(String::as_str).collect();
        assert_eq!(
            Root::new(&[], &names).only().book_files.len(),
            MAX_FILES_PER_DIR
        );
    }

    #[test]
    fn eval_options_are_the_lines_with_a_name_and_a_value() {
        let root = Root::new(&[], &["p/eval/nn.bin", "p/eval_options.txt"]);
        root.put(
            "p/eval/eval_options.txt",
            b"# FV_SCALE 1\n// FV_SCALE 2\n\nNoValue\nFV_SCALE 24\r\n  LS_MODE \t two words  \n",
        );

        let found = root.only();

        let options: Vec<_> = found
            .eval_options
            .iter()
            .map(|o| (o.name.as_str(), o.value.as_str()))
            .collect();
        assert_eq!(options, [("FV_SCALE", "24"), ("LS_MODE", "two words")]);
        assert_eq!(entries(&found.eval_files), ["nn.bin"]);
        assert!(!found.eval_options_outside_eval);
    }

    #[test]
    fn eval_options_outside_eval_are_reported_and_not_read() {
        let root = Root::new(&["p/eval"], &[]);
        root.put("p/eval_options.txt", b"FV_SCALE 24");

        let found = root.only();

        assert!(found.eval_options.is_empty());
        assert!(found.eval_options_outside_eval);
    }

    #[test]
    fn eval_options_over_the_size_limit_are_not_read() {
        let root = Root::new(&[], &[]);
        let mut text = b"FV_SCALE 24\n#".to_vec();
        text.resize(MAX_EVAL_OPTIONS_BYTES as usize, b'x');
        root.put("p/eval/eval_options.txt", &text);
        assert_eq!(root.only().eval_options.len(), 1);

        text.push(b'x');
        root.put("p/eval/eval_options.txt", &text);
        assert!(root.only().eval_options.is_empty());
    }
}
