//! 評価関数と定跡のフォルダ（`<ai_root>/<名前>/{eval,book}`）。候補に表示するファイルの規則と、
//! 作成済みであるかどうかの判定を隠蔽する。

use serde::Serialize;
use std::{fs, path::Path};

use ::fs::error::{FsError, FsErrorCode};

use super::dir::{kind_of, FsKind};
use super::engines::ENGINES_DIR;
use super::is_os_or_tool_file;
use crate::engine::eval_arch::read_eval_type;

const EVAL_DIR: &str = "eval";
const BOOK_DIR: &str = "book";

const PROFILE_SUBS: [&str; 2] = [EVAL_DIR, BOOK_DIR];

// やねうら王は、`isready` の処理で、`EvalDir` のフォルダのこのファイルを読み込み、
// 受信したオプションの値を上書きする。
const EVAL_OPTIONS_FILE: &str = "eval_options.txt";

const MAX_EVAL_OPTIONS_BYTES: u64 = 64 * 1024;

const EVAL_COMPANION_FILES: [&str; 2] = [EVAL_OPTIONS_FILE, "progress.bin"];

const NOT_EVAL_EXTENSIONS: [&str; 20] = [
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "json", "txt", "md", "html", "htm",
    "pdf", "ini", "yaml", "yml", "toml", "cfg", "log",
];

// やねうら王が読み込める定跡の拡張子である。`.ybb` は、`BookFile` に `.db` の名前を送った場合だけ読み込む。
const BOOK_EXTENSIONS: [&str; 2] = ["db", "ybb"];

const MAX_FILES_PER_DIR: usize = 200;

/// `eval/` または `book/` の直下にある、選択できる1つのファイル。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct FileCandidate {
    pub entry: String,
    pub path: String,
    /// `File` または `Symlink`。シンボリックリンクのリンク先は検査しない。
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

fn is_listed(dir: &Path) -> bool {
    PROFILE_SUBS.iter().any(|sub| dir.join(sub).is_dir())
}

fn has_any_content(dir: &Path) -> bool {
    PROFILE_SUBS.iter().any(|sub| {
        fs::read_dir(dir.join(sub))
            .map(|mut it| it.next().is_some())
            .unwrap_or(false)
    })
}

/// `profile` を、作成済みの評価関数と定跡のフォルダとして扱うかどうかを返す。`true` の場合は、
/// 同じ名前での作成を拒否する。
///
/// `eval/` と `book/` の両方がある場合と、片方だけがあって、その中に項目がある場合に `true` を返す。
/// 作成が途中で失敗したフォルダは `false` になるので、もう一度作成できる。
pub fn already_made(profile: &Path) -> bool {
    let complete = PROFILE_SUBS.iter().all(|sub| profile.join(sub).is_dir());
    complete || (is_listed(profile) && has_any_content(profile))
}

/// `profile` に `eval/` と `book/` を作成する。存在するフォルダは変更しない。`profile` がない場合は、
/// `profile` も作成する。
///
/// # エラー
///
/// `eval` または `book` という名前のファイルがある場合は、`InvalidType` を返す。作成に失敗した場合は、
/// OS のエラーを変換して返す。どちらの場合も、`path` は失敗したパスである。
pub fn create_dirs(profile: &Path) -> Result<(), FsError> {
    for sub in PROFILE_SUBS {
        let dir = profile.join(sub);

        if dir.exists() && !dir.is_dir() {
            return Err(FsError::new(
                FsErrorCode::InvalidType,
                "a file blocks the profile directory",
            )
            .with_path(dir.to_string_lossy().to_string()));
        }

        fs::create_dir_all(&dir)
            .map_err(|e| FsError::from(e).with_path(dir.to_string_lossy().to_string()))?;
    }
    Ok(())
}

/// `ai_root` の直下の、評価関数と定跡のフォルダを、名前の昇順で返す。
///
/// `eval/` と `book/` のどちらもないフォルダと、`engines` という名前のフォルダは除外する。
/// `eval/` と `book/` から読み取る項目は、それぞれ `MAX_FILES_PER_DIR` 件までである。
///
/// # エラー
///
/// `ai_root` を開けない場合と、直下の項目を読み取れない場合に、OS のエラーの文を返す。
pub fn read_all(ai_root: &Path) -> Result<Vec<ProfileCandidate>, String> {
    let mut out = vec![];

    for entry in fs::read_dir(ai_root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.is_empty() || name == ENGINES_DIR {
            continue;
        }

        let path = entry.path();
        if !path.is_dir() {
            continue;
        }

        if !is_listed(&path) {
            continue;
        }

        let eval_dir = path.join(EVAL_DIR);
        let book_dir = path.join(BOOK_DIR);
        let has_eval_dir = eval_dir.is_dir();
        let has_book_dir = book_dir.is_dir();

        let eval_files = if has_eval_dir {
            list_file_candidates(&eval_dir, None, MAX_FILES_PER_DIR)
                .into_iter()
                .filter(|f| could_be_an_eval(&f.entry))
                .map(|f| FileCandidate {
                    eval_type: read_eval_type(Path::new(&f.path)),
                    ..f
                })
                .collect()
        } else {
            vec![]
        };
        let eval_options_inside = eval_dir.join(EVAL_OPTIONS_FILE);
        let eval_options = read_eval_options(&eval_options_inside);
        let eval_options_outside_eval =
            !eval_options_inside.is_file() && path.join(EVAL_OPTIONS_FILE).is_file();

        let book_files = if has_book_dir {
            list_file_candidates(&book_dir, Some(&BOOK_EXTENSIONS), MAX_FILES_PER_DIR)
        } else {
            vec![]
        };

        out.push(ProfileCandidate {
            name,
            path: path.to_string_lossy().to_string(),
            has_eval_dir,
            has_book_dir,
            eval_files,
            eval_options,
            eval_options_outside_eval,
            book_files,
        });
    }

    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

fn could_be_an_eval(name: &str) -> bool {
    let lower = name.to_lowercase();
    if EVAL_COMPANION_FILES.contains(&lower.as_str()) {
        return false;
    }
    let ext = Path::new(&lower).extension().and_then(|e| e.to_str());
    !ext.is_some_and(|e| NOT_EVAL_EXTENSIONS.contains(&e))
}

fn read_eval_options(path: &Path) -> Vec<EvalOption> {
    let Ok(meta) = fs::metadata(path) else {
        return vec![];
    };
    if !meta.is_file() || meta.len() > MAX_EVAL_OPTIONS_BYTES {
        return vec![];
    }
    let Ok(bytes) = fs::read(path) else {
        return vec![];
    };
    parse_eval_options(&String::from_utf8_lossy(&bytes))
}

fn parse_eval_options(text: &str) -> Vec<EvalOption> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.starts_with('#') && !line.starts_with("//"))
        .filter_map(|line| {
            let (name, value) = line.split_once(char::is_whitespace)?;
            let value = value.trim();
            (!value.is_empty()).then(|| EvalOption {
                name: name.to_string(),
                value: value.to_string(),
            })
        })
        .collect()
}

fn list_file_candidates(dir: &Path, ext_filter: Option<&[&str]>, max: usize) -> Vec<FileCandidate> {
    let mut out: Vec<FileCandidate> = vec![];

    let it = match fs::read_dir(dir) {
        Ok(it) => it,
        Err(_) => return out,
    };

    for entry in it.take(max) {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };

        let path = entry.path();
        let kind = kind_of(&path);

        match kind {
            FsKind::File | FsKind::Symlink => {}
            _ => continue,
        }

        if let Some(exts) = ext_filter {
            let ok = path
                .extension()
                .and_then(|s| s.to_str())
                .is_some_and(|s| exts.iter().any(|ext| s.eq_ignore_ascii_case(ext)));
            if !ok {
                continue;
            }
        }

        let entry_name = entry.file_name().to_string_lossy().to_string();
        if is_os_or_tool_file(&entry_name) {
            continue;
        }

        out.push(FileCandidate {
            entry: entry_name,
            path: path.to_string_lossy().to_string(),
            kind,
            eval_type: None,
        });
    }

    out.sort_by(|a, b| a.entry.cmp(&b.entry));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::dir::temp_dir;

    fn names(root: &Path) -> Vec<String> {
        read_all(root)
            .expect("読める")
            .into_iter()
            .map(|p| p.name)
            .collect()
    }

    #[test]
    fn only_folders_with_eval_or_book_are_listed() {
        let root = temp_dir("ai-profile-listed");
        fs::create_dir_all(root.join("b-eval/eval")).expect("作れない");
        fs::create_dir_all(root.join("a-book/book")).expect("作れない");
        fs::create_dir_all(root.join("Z-both/eval")).expect("作れない");
        fs::create_dir_all(root.join("plain")).expect("作れない");
        fs::create_dir_all(root.join(ENGINES_DIR).join("eval")).expect("作れない");

        assert_eq!(names(&root), ["Z-both", "a-book", "b-eval"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_differently_cased_engines_folder_is_still_listed() {
        let root = temp_dir("ai-profile-cased");
        fs::create_dir_all(root.join("Engines/eval")).expect("作れない");

        assert_eq!(names(&root), ["Engines"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn each_subfolder_is_reported_on_its_own() {
        let root = temp_dir("ai-profile-subs");
        fs::create_dir_all(root.join("eval-only/eval")).expect("作れない");
        fs::create_dir_all(root.join("book-only/book")).expect("作れない");

        let found = read_all(&root).expect("読める");

        let book_only = &found[0];
        assert_eq!(book_only.name, "book-only");
        assert!(!book_only.has_eval_dir && book_only.has_book_dir);
        let eval_only = &found[1];
        assert!(eval_only.has_eval_dir && !eval_only.has_book_dir);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn files_left_by_the_os_are_not_candidates() {
        let root = temp_dir("ai-profile-os-files");
        let eval = root.join("suisho/eval");
        let book = root.join("suisho/book");
        fs::create_dir_all(&eval).expect("作れない");
        fs::create_dir_all(&book).expect("作れない");
        for name in [
            ".DS_Store",
            "._nn.nnue",
            "desktop.ini",
            "Thumbs.db",
            "nn.nnue",
        ] {
            fs::write(eval.join(name), b"x").expect("書けない");
        }
        for name in ["._user_book1.db", "Thumbs.db", "user_book1.db"] {
            fs::write(book.join(name), b"x").expect("書けない");
        }

        let found = read_all(&root).expect("読める");

        let entries = |files: &[FileCandidate]| -> Vec<String> {
            files.iter().map(|f| f.entry.clone()).collect()
        };
        assert_eq!(entries(&found[0].eval_files), ["nn.nnue"]);
        assert_eq!(entries(&found[0].book_files), ["user_book1.db"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn files_shipped_beside_an_eval_are_not_offered_as_one() {
        let root = temp_dir("ai-profile-eval-companions");
        let eval = root.join("tuyoura/eval");
        fs::create_dir_all(&eval).expect("作れない");
        for name in [
            "nn.bin",
            "model.onnx",
            "Progress.bin",
            "banner.PNG",
            "tag.json",
            "README.md",
        ] {
            fs::write(eval.join(name), "").expect("書けない");
        }

        let found = read_all(&root).expect("読める");

        let offered: Vec<_> = found[0]
            .eval_files
            .iter()
            .map(|f| f.entry.as_str())
            .collect();
        assert_eq!(offered, ["model.onnx", "nn.bin"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn eval_options_in_eval_are_read_and_not_offered_as_an_eval() {
        let root = temp_dir("ai-profile-eval-options");
        let profile = root.join("tuyoura");
        fs::create_dir_all(profile.join("eval")).expect("作れない");
        fs::write(profile.join("eval/nn.bin"), "").expect("書けない");
        fs::write(
            profile.join("eval/eval_options.txt"),
            "FV_SCALE 24\r\n# memo\r\n\r\nNoValue\r\nBookFile  user_book1.db \r\n",
        )
        .expect("書けない");

        let found = read_all(&root).expect("読める");

        let eval: Vec<_> = found[0]
            .eval_files
            .iter()
            .map(|f| f.entry.as_str())
            .collect();
        assert_eq!(eval, ["nn.bin"]);
        assert_eq!(
            found[0].eval_options,
            [
                EvalOption {
                    name: "FV_SCALE".to_string(),
                    value: "24".to_string()
                },
                EvalOption {
                    name: "BookFile".to_string(),
                    value: "user_book1.db".to_string()
                },
            ]
        );
        assert!(!found[0].eval_options_outside_eval);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn eval_options_outside_eval_are_reported_and_not_read() {
        let root = temp_dir("ai-profile-eval-options-outside");
        let profile = root.join("tuyoura");
        fs::create_dir_all(profile.join("eval")).expect("作れない");
        fs::write(profile.join("eval_options.txt"), "FV_SCALE 24\n").expect("書けない");

        let found = read_all(&root).expect("読める");
        assert!(found[0].eval_options.is_empty());
        assert!(found[0].eval_options_outside_eval);

        fs::write(profile.join("eval/eval_options.txt"), "FV_SCALE 40\n").expect("書けない");
        let found = read_all(&root).expect("読める");
        assert!(!found[0].eval_options_outside_eval);
        assert_eq!(found[0].eval_options[0].value, "40");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn files_are_listed_and_books_are_filtered_by_extension() {
        let root = temp_dir("ai-profile-files");
        let profile = root.join("suisho");
        fs::create_dir_all(profile.join("eval/nested")).expect("作れない");
        fs::create_dir_all(profile.join("book")).expect("作れない");
        for file in [
            "eval/nn.bin",
            "eval/README.txt",
            "book/a.db",
            "book/B.DB",
            "book/c.txt",
            "book/user_book1.ybb",
            "book/D.YBB",
            "book/e.bin",
        ] {
            fs::write(profile.join(file), "").expect("書けない");
        }

        let found = read_all(&root).expect("読める");

        let eval: Vec<_> = found[0]
            .eval_files
            .iter()
            .map(|f| f.entry.as_str())
            .collect();
        assert_eq!(eval, ["nn.bin"]);
        let books: Vec<_> = found[0]
            .book_files
            .iter()
            .map(|f| f.entry.as_str())
            .collect();
        assert_eq!(books, ["B.DB", "D.YBB", "a.db", "user_book1.ybb"]);
        let _ = fs::remove_dir_all(&root);
    }
}
