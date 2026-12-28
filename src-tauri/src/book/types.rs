//! フロントエンドと送受信する定跡の型。定跡の形式の拡張子と、画面に表示する形式の名前を隠蔽する。

use serde::{Deserialize, Serialize};
use std::path::Path;

/// 開いた定跡を指す値。定跡を閉じた後も、同じ値を別の定跡に割り当てない。
pub type BookHandle = u64;

macro_rules! book_formats {
    ($( $(#[$meta:meta])* $name:ident ),+ $(,)?) => {
        /// 拡張子で判定する定跡のファイルの形式。開けない形式を含む。
        #[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
        #[serde(rename_all = "camelCase")]
        pub enum BookFormat {
            $( $(#[$meta])* $name ),+
        }

        impl BookFormat {
            /// 全部の形式。開けない形式を含む。
            pub(crate) const ALL: &'static [BookFormat] = &[
                $( BookFormat::$name ),+
            ];
        }
    };
}

book_formats! {
    YaneuraouDb,
    AperyBin,
    ShogiGuiSbk,
    YaneuraouYbb,
}

impl BookFormat {
    /// 画面の文に使用する、拡張子を含む形式の名前。
    pub(crate) fn display_name(self) -> &'static str {
        match self {
            BookFormat::YaneuraouDb => "やねうら王テキスト定跡 (.db)",
            BookFormat::AperyBin => "Apery 定跡 (.bin)",
            BookFormat::ShogiGuiSbk => "ShogiGUI 定跡 (.sbk)",
            BookFormat::YaneuraouYbb => "やねうら王バイナリ定跡 (.ybb)",
        }
    }

    /// 最後の拡張子で形式を判定する。大文字と小文字を区別しない。拡張子がない場合と、
    /// 対応する形式がない場合は `None` を返す。
    ///
    /// ファイルの内容と、ファイルの有無は確認しない。
    pub(crate) fn from_path(path: &Path) -> Option<Self> {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase());

        match ext.as_deref() {
            Some("db") => Some(BookFormat::YaneuraouDb),
            Some("bin") => Some(BookFormat::AperyBin),
            Some("sbk") => Some(BookFormat::ShogiGuiSbk),
            Some("ybb") => Some(BookFormat::YaneuraouYbb),
            _ => None,
        }
    }
}

/// 定跡に登録されている1つの指し手。`None` は、定跡に値がないか、値を読み取れなかったことを示す。
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookMove {
    /// USI の形式の指し手（`7g7f`、`P*5e` など）
    pub usi_move: String,
    /// 相手の応手。定跡の値が `none` の場合は `None`
    pub ponder: Option<String>,
    /// 手番の側から見た評価値
    pub value: Option<i32>,
    /// 評価値を計算した探索の深さ
    pub depth: Option<i32>,
    /// 指し手の出現回数
    pub count: Option<u64>,
}

impl From<&oxshogi_book::BookMove> for BookMove {
    fn from(read: &oxshogi_book::BookMove) -> Self {
        Self {
            usi_move: read.usi_move.clone(),
            ponder: read.ponder.clone(),
            value: read.value,
            depth: read.depth,
            count: read.count,
        }
    }
}

/// 開いている定跡の情報。
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookInfo {
    pub handle: BookHandle,
    /// シンボリックリンクを解決した絶対パス
    pub path: String,
    pub format: BookFormat,
    /// 検索できる局面の数。手数だけが異なる局面は1つに数える。`.db` の `# NOE:` の値ではない。
    ///
    /// 数を取得できない形式の場合は `None` である。0 は、局面がないことを示す
    pub position_count: Option<u64>,
    /// 読み取れなかったフィールドの数。数を取得できない形式の場合は `None` である。
    ///
    /// 1以上の場合は、指し手の値の `None` が、定跡に値がないことを示すとは限らない
    pub dropped_fields: Option<u64>,
}

#[derive(Deserialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenBookInput {
    /// 定跡のファイルの絶対パス。
    ///
    /// 空のパス、NUL を含むパス、相対パス、リンク先の形式が異なるシンボリックリンクは `InvalidPath`、
    /// フォルダは `InvalidType` で失敗する
    pub path: String,
}

#[derive(Deserialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct LookupBookMovesInput {
    pub handle: BookHandle,
    /// 局面の SFEN。`position`、`sfen`、手数は省略できる。`startpos` も指定できる。
    ///
    /// 数字ではない手数と、`moves` などの余分なトークンは `InvalidSfen` で失敗する
    pub sfen: String,
}

#[derive(Deserialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookHandleInput {
    pub handle: BookHandle,
}

#[derive(Deserialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct WalkBookLinesInput {
    #[serde(flatten)]
    pub position: LookupBookMovesInput,
    /// `position` の局面の指し手。`lookup_book_moves` が返した `usi_move` を指定する。
    ///
    /// 検索の回数は、指し手の数に比例する
    pub moves: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn format_of(path: &str) -> Option<BookFormat> {
        BookFormat::from_path(&PathBuf::from(path))
    }

    #[test]
    fn detects_each_known_extension() {
        assert_eq!(
            format_of("/books/standard.db").unwrap(),
            BookFormat::YaneuraouDb
        );
        assert_eq!(format_of("/books/book.bin").unwrap(), BookFormat::AperyBin);
        assert_eq!(
            format_of("/books/book.sbk").unwrap(),
            BookFormat::ShogiGuiSbk
        );
        assert_eq!(
            format_of("/books/book.ybb").unwrap(),
            BookFormat::YaneuraouYbb
        );
    }

    #[test]
    fn extension_match_ignores_case() {
        assert_eq!(
            format_of("/books/STANDARD.DB").unwrap(),
            BookFormat::YaneuraouDb
        );
    }

    #[test]
    fn rejects_unknown_and_missing_extension() {
        for path in ["/books/book.txt", "/books/book", "/books/.db/x"] {
            assert_eq!(format_of(path), None, "path={path}");
        }
    }

    #[test]
    fn uses_only_the_last_extension() {
        assert_eq!(format_of("/books/standard.db.bak"), None);
        assert_eq!(
            format_of("/books/standard.bak.db").unwrap(),
            BookFormat::YaneuraouDb
        );
    }
}
