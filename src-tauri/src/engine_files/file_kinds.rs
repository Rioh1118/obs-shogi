//! エンジンのフォルダにある項目の種類の判定と、候補に含めるファイルの条件。

use serde::Serialize;
use std::{fs, path::Path};

/// 評価関数のフォルダに配置する、エンジンのオプションの値を記載したファイルの名前。
///
/// やねうら王は、`isready` の処理で、`EvalDir` のフォルダのこのファイルを読み込み、受信したオプションの値を上書きする。
pub const EVAL_OPTIONS_FILE: &str = "eval_options.txt";

const FILES_BESIDE_AN_EVAL: [&str; 2] = [EVAL_OPTIONS_FILE, "progress.bin"];

const EXTENSIONS_OF_NON_EVALS: [&str; 20] = [
    "bmp", "cfg", "gif", "htm", "html", "ico", "ini", "jpeg", "jpg", "json", "log", "md", "pdf",
    "png", "svg", "toml", "txt", "webp", "yaml", "yml",
];

// やねうら王が読み込める定跡の拡張子である。`.ybb` は、`BookFile` に `.db` の名前を送った場合だけ読み込む。
const BOOK_EXTENSIONS: [&str; 2] = ["db", "ybb"];

/// パスにある項目の種類。シンボリックリンクは、リンク先の種類ではなく `Symlink` になる。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum FsKind {
    File,
    Dir,
    Symlink,
    /// 項目がない場合、情報を取得できない場合、ファイルとフォルダのどちらでもない場合（ソケットなど）
    Unknown,
}

impl FsKind {
    /// `path` の項目の種類を返す。リンク先は確認しない。
    pub fn of(path: &Path) -> Self {
        match fs::symlink_metadata(path).map(|found| found.file_type()) {
            Ok(found) if found.is_symlink() => Self::Symlink,
            Ok(found) if found.is_dir() => Self::Dir,
            Ok(found) if found.is_file() => Self::File,
            _ => Self::Unknown,
        }
    }
}

/// 評価関数と定跡のフォルダで、候補として列挙するファイルの用途。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileUse {
    Eval,
    Book,
}

impl FileUse {
    pub const ALL: [Self; 2] = [Self::Eval, Self::Book];

    /// この用途のファイルを保存するフォルダの名前を返す。
    pub fn folder(self) -> &'static str {
        match self {
            Self::Eval => "eval",
            Self::Book => "book",
        }
    }

    /// `name` のファイルを候補に含めるかどうかを返す。大文字と小文字を区別しない。
    ///
    /// 評価関数の拡張子は決まっていないので、評価関数ではないと分かる名前だけを除外する。
    pub fn accepts(self, name: &str) -> bool {
        if is_os_or_tool_file(name) {
            return false;
        }
        let name = name.to_lowercase();
        let extension = Path::new(&name).extension().and_then(|e| e.to_str());
        let has_one_of = |known: &[&str]| extension.is_some_and(|e| known.contains(&e));
        match self {
            Self::Eval => {
                !FILES_BESIDE_AN_EVAL.contains(&name.as_str())
                    && !has_one_of(&EXTENSIONS_OF_NON_EVALS)
            }
            Self::Book => has_one_of(&BOOK_EXTENSIONS),
        }
    }
}

/// OS またはツールが作成したファイルの名前であるかどうかを返す。`.` で開始する名前は、全部が該当する。
///
/// macOS の Finder は `.DS_Store` を、macOS は拡張属性を保存できないボリュームに `._` で
/// 開始するファイルを、Windows のエクスプローラーは `desktop.ini` と `Thumbs.db` を作成する。
pub fn is_os_or_tool_file(name: &str) -> bool {
    name.starts_with('.')
        || ["desktop.ini", "thumbs.db"]
            .iter()
            .any(|known| name.eq_ignore_ascii_case(known))
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::dir::temp_dir;

    #[test]
    fn the_kind_of_an_entry_is_file_dir_or_unknown() {
        let dir = temp_dir("kind");
        fs::write(dir.join("nn.bin"), "").unwrap();

        assert_eq!(FsKind::of(&dir.join("nn.bin")), FsKind::File);
        assert_eq!(FsKind::of(&dir), FsKind::Dir);
        assert_eq!(FsKind::of(&dir.join("missing")), FsKind::Unknown);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_a_symlink_whatever_it_points_to() {
        let dir = temp_dir("kind-link");
        fs::write(dir.join("nn.bin"), "").unwrap();
        for (target, link) in [("nn.bin", "to-file"), (".", "to-dir"), ("gone", "broken")] {
            std::os::unix::fs::symlink(dir.join(target), dir.join(link)).unwrap();
            assert_eq!(FsKind::of(&dir.join(link)), FsKind::Symlink, "{link}");
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn files_made_by_the_os_are_accepted_for_no_use() {
        for name in [
            ".DS_Store",
            "._nn.bin",
            "._user.db",
            "desktop.ini",
            "Thumbs.db",
        ] {
            assert!(is_os_or_tool_file(name), "{name}");
            for file_use in FileUse::ALL {
                assert!(!file_use.accepts(name), "{name} {file_use:?}");
            }
        }
        assert!(!is_os_or_tool_file("nn.bin"));
    }

    #[test]
    fn an_eval_is_any_file_not_known_to_be_something_else() {
        for name in ["nn.bin", "model.onnx", "halfkp", "NN.BIN"] {
            assert!(FileUse::Eval.accepts(name), "{name}");
        }
        for name in [
            "Progress.bin",
            "eval_options.txt",
            "readme.txt",
            "a.PNG",
            "a.json",
            "a.md",
        ] {
            assert!(!FileUse::Eval.accepts(name), "{name}");
        }
    }

    #[test]
    fn a_book_is_a_db_or_ybb_file() {
        for name in ["user.db", "USER.DB", "user.ybb"] {
            assert!(FileUse::Book.accepts(name), "{name}");
        }
        for name in ["user.txt", "db", "user.db.bak"] {
            assert!(!FileUse::Book.accepts(name), "{name}");
        }
    }
}
