//! 棋譜のファイルの形式と、拡張子の対応。

use std::path::Path;

use serde::{Deserialize, Serialize};

use ::fs::path::lowercase_extension;

/// 棋譜のファイルの形式。
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum KifuFormat {
    Kif,
    Ki2,
    Csa,
    Jkf,
}

impl KifuFormat {
    /// `path` の拡張子の形式を返す。大文字と小文字を区別しない。棋譜の拡張子ではない場合は `None` を返す。
    pub fn of_path(path: &Path) -> Option<Self> {
        match lowercase_extension(path)?.as_str() {
            "kif" => Some(Self::Kif),
            "ki2" => Some(Self::Ki2),
            "csa" => Some(Self::Csa),
            "jkf" => Some(Self::Jkf),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::fs::path::is_kifu_file;

    #[test]
    fn a_path_has_a_format_exactly_when_it_is_a_kifu_file() {
        for (name, format) in [
            ("a.kif", Some(KifuFormat::Kif)),
            ("a.KI2", Some(KifuFormat::Ki2)),
            ("a.Csa", Some(KifuFormat::Csa)),
            ("a.jkf", Some(KifuFormat::Jkf)),
            ("a.json", None),
            ("a.kif.txt", None),
            ("kif", None),
            (".kif", None),
        ] {
            let path = Path::new(name);
            assert_eq!(KifuFormat::of_path(path), format, "{name}");
            assert_eq!(is_kifu_file(path), format.is_some(), "{name}");
        }
    }

    #[test]
    fn the_screen_names_a_format_by_its_extension() {
        for name in ["kif", "ki2", "csa", "jkf"] {
            let format: KifuFormat =
                serde_json::from_value(name.into()).expect("画面が送る名前を読めること");
            assert_eq!(
                KifuFormat::of_path(Path::new(&format!("a.{name}"))),
                Some(format)
            );
        }
        for name in ["json", "KIF", "xxx", ""] {
            serde_json::from_value::<KifuFormat>(name.into())
                .expect_err("画面が送らない名前は拒否すること");
        }
    }
}
