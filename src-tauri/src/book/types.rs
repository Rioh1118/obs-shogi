//! フロントエンドと送受信する定跡の型。定跡の形式の拡張子と、画面に表示する形式の名前を隠蔽する。

use std::path::Path;

use serde::{Deserialize, Serialize};

/// 開いた定跡を指す値。定跡を閉じた後も、同じ値を別の定跡に割り当てない。
pub type BookHandle = u64;

/// 拡張子で判定する定跡のファイルの形式。開けない形式を含む。
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum BookFormat {
    YaneuraouDb,
    AperyBin,
    ShogiGuiSbk,
    YaneuraouYbb,
}

impl BookFormat {
    /// 読み取りを実装している形式。
    pub(crate) const READABLE: [BookFormat; 2] = [Self::YaneuraouDb, Self::YaneuraouYbb];

    /// 画面の文に使用する、拡張子を含む形式の名前。
    pub(crate) fn display_name(self) -> &'static str {
        match self {
            Self::YaneuraouDb => "やねうら王テキスト定跡 (.db)",
            Self::AperyBin => "Apery 定跡 (.bin)",
            Self::ShogiGuiSbk => "ShogiGUI 定跡 (.sbk)",
            Self::YaneuraouYbb => "やねうら王バイナリ定跡 (.ybb)",
        }
    }

    /// 開ける全部の形式の名前を「か」で連結して返す。画面に表示する文に使用する。
    pub(crate) fn readable_names() -> String {
        Self::READABLE.map(Self::display_name).join("か")
    }

    /// 最後の拡張子で形式を判定する。大文字と小文字を区別しない。拡張子がない場合と、
    /// 対応する形式がない場合は `None` を返す。
    ///
    /// ファイルの内容と、ファイルの有無は確認しない。
    pub(crate) fn from_path(path: &Path) -> Option<Self> {
        let extension = path.extension()?.to_str()?.to_ascii_lowercase();
        match extension.as_str() {
            "db" => Some(Self::YaneuraouDb),
            "bin" => Some(Self::AperyBin),
            "sbk" => Some(Self::ShogiGuiSbk),
            "ybb" => Some(Self::YaneuraouYbb),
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

impl From<oxshogi_book::BookMove> for BookMove {
    fn from(read: oxshogi_book::BookMove) -> Self {
        Self {
            usi_move: read.usi_move,
            ponder: read.ponder,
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

/// 1つの指し手から手順をたどった結果。
#[derive(Serialize, Debug, Clone, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookLine {
    /// 最初の指し手。指定された文字列をそのまま返す
    pub usi_move: String,
    /// 最初の指し手を含む、進めた手数。
    ///
    /// 1 は、指した後の局面が定跡にないことを示す。0 は、最初の指し手を指せないことを示す
    pub plies: u32,
    pub stopped: BookWalkStop,
}

/// 手順をたどる処理を終了した理由。
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum BookWalkStop {
    /// 次の局面が定跡にない
    OutOfBook,
    /// 手数の上限（64手）に達した。その後の手順が定跡にある場合がある
    DepthCap,
    /// 定跡の指し手を、その局面で指せない。反則の指し手を含む
    BrokenMove,
}

impl From<oxshogi_book::BookLine> for BookLine {
    fn from(walked: oxshogi_book::BookLine) -> Self {
        Self {
            usi_move: walked.usi_move,
            plies: walked.plies,
            stopped: match walked.stopped {
                oxshogi_book::BookWalkStop::OutOfBook => BookWalkStop::OutOfBook,
                oxshogi_book::BookWalkStop::DepthCap => BookWalkStop::DepthCap,
                oxshogi_book::BookWalkStop::BrokenMove => BookWalkStop::BrokenMove,
                // `oxshogi_book::BookWalkStop` は `#[non_exhaustive]` なので、全部の種類を列挙できない。
                _ => BookWalkStop::BrokenMove,
            },
        }
    }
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

    #[test]
    fn the_last_extension_decides_the_format_ignoring_case() {
        for (path, expected) in [
            ("/books/standard.db", Some(BookFormat::YaneuraouDb)),
            ("/books/STANDARD.DB", Some(BookFormat::YaneuraouDb)),
            ("/books/standard.bak.db", Some(BookFormat::YaneuraouDb)),
            ("/books/book.bin", Some(BookFormat::AperyBin)),
            ("/books/book.sbk", Some(BookFormat::ShogiGuiSbk)),
            ("/books/book.ybb", Some(BookFormat::YaneuraouYbb)),
            ("/books/standard.db.bak", None),
            ("/books/book.txt", None),
            ("/books/book", None),
            ("/books/.db/x", None),
        ] {
            assert_eq!(BookFormat::from_path(Path::new(path)), expected, "{path}");
        }
    }
}
