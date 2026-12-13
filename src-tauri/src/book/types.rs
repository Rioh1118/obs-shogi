use serde::{Deserialize, Serialize};
use std::path::Path;

/// 開いている定跡を指す識別子。一度配ったものは close 後も配り直さない。
pub type BookHandle = u64;

/// 形式の宣言。**列挙と全件の配列を1つの綴りから作る**（`error.rs` の `book_error_codes!` と同じ形）。
///
/// 手で配列を持つと、形式を足したときに配列だけ直し忘れても通り、
/// 開ける形式の一覧（`formats` の `readable_format_names`）から黙って外れる。
macro_rules! book_formats {
    ($( $(#[$meta:meta])* $name:ident ),+ $(,)?) => {
        /// 定跡ファイルの形式。判別は拡張子で行う。
        #[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
        #[serde(rename_all = "camelCase")]
        pub enum BookFormat {
            $( $(#[$meta])* $name ),+
        }

        impl BookFormat {
            /// 宣言から導いた全件。開けるかどうかは問わない（開けるのは `formats` の表が決める）
            pub(crate) const ALL: &'static [BookFormat] = &[
                $( BookFormat::$name ),+
            ];
        }
    };
}

book_formats! {
    /// やねうら王テキスト定跡 `.db`
    YaneuraouDb,
    /// Apery バイナリ定跡 `.bin`
    AperyBin,
    /// ShogiGUI 定跡 `.sbk`
    ShogiGuiSbk,
    /// やねうら王バイナリ定跡 `.ybb`
    YaneuraouYbb,
}

impl BookFormat {
    /// 利用者に見せる名前。enum のバリアント名をそのまま出さないため。
    pub(crate) fn display_name(self) -> &'static str {
        match self {
            BookFormat::YaneuraouDb => "やねうら王テキスト定跡 (.db)",
            BookFormat::AperyBin => "Apery 定跡 (.bin)",
            BookFormat::ShogiGuiSbk => "ShogiGUI 定跡 (.sbk)",
            BookFormat::YaneuraouYbb => "やねうら王バイナリ定跡 (.ybb)",
        }
    }

    /// 拡張子から形式を決める。拡張子が無い / 知らない場合は `None`。
    ///
    /// ShogiHome は既知の3拡張子以外を Apery と見なすが、それをすると別物の
    /// ファイルを固定長レコードとして読み進めてしまうため、ここでは判別しない。
    /// 利用者に見せる失敗は呼び出し側（`open`）が組む。案内に出す「開ける形式」は
    /// このレイヤより上（`formats` の表）が決めるので、ここでは組めない。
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

/// 定跡が持つ1手ぶんの情報。
///
/// `value` / `depth` / `count` は形式によっては存在せず、同じ形式でも行ごとに
/// 欠けることがあるので optional。出典: やねうら王 `source/book/book.h:51-68`（`v9.40` 時点）。
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookMove {
    /// USI 表記の指し手（`7g7f` / `P*5e` など）
    pub usi_move: String,
    /// 相手の応手。定跡に `none` と書かれていた場合は `None`
    pub ponder: Option<String>,
    /// 手番側から見た評価値
    pub value: Option<i32>,
    /// この手を決めたときの探索深さ
    pub depth: Option<i32>,
    /// この手が選ばれた回数
    pub count: Option<u64>,
}

/// `oxshogi_book::BookMove` は serde を持たないので、フロントへ渡す前にこの型へ写す。欄は同じ。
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

/// 開いている定跡のメタ情報。
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookInfo {
    pub handle: BookHandle,
    /// 開いた定跡の実体のパス（symlink を解決したもの）
    pub path: String,
    pub format: BookFormat,
    /// 収録局面の数。指し手の数ではない。
    ///
    /// 開いた時点で確定する。
    ///
    /// **意味は「`lookup` が引きうるキーの数」。** 正規化して重複をまとめた後の数で、
    /// ファイルの申告値（やねうら王の `# NOE:N` など）ではない。申告値で埋めると、
    /// 同じファイルが reader の実装によって別の数を出す（申告は正規化前・重複込み）。
    /// 複数の定跡を並べたとき、この数字で厚さを比べられなくなる。
    ///
    /// 申告値の使い道は、**ファイルから読んだ局面行の本数**と突き合わせて途中で
    /// 切れたファイルを見つけること。この数（正規化・重複をまとめた後）と
    /// 比べてはいけない。手数違いの重複がある正常な定跡が拒否される。
    ///
    /// **数えられない形式は `null`。** 0 は「本当に0局面」を意味する。
    /// 同じ値にすると、局面数の書かれていない定跡が「空の定跡」として表示される
    pub position_count: Option<u64>,
    /// 読めずに捨てた欄の数。**0 でないなら、候補手の `value` / `depth` /
    /// `count` の `null` は「もともと無い」ではなく「読み損ねた」かもしれない。**
    ///
    /// 欄がずれた定跡（列を1つ落とした自作定跡など）を開くと、
    /// `optional_number` が `Err` を `None` に潰して開くこと自体は成功する
    /// （1つの綴りのために数百 MB を捨てない、という判断）。
    /// **その事実がここに出ないと、利用者に区別する材料が1つも無い。**
    ///
    /// **数えられない形式は `null`。**
    pub dropped_fields: Option<u64>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenBookInput {
    /// 定跡ファイルの絶対パス。空・NUL 入り・相対パスは `InvalidPath` になる。
    /// symlink は実体に解決され、`BookInfo::path` には実体が入る。指定した綴りと
    /// 実体の形式が食い違う場合も `InvalidPath`。
    /// ファイル以外（ディレクトリなど）を指すと `InvalidType`
    pub path: String,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LookupBookMovesInput {
    pub handle: BookHandle,
    /// 局面の SFEN。手数は付いていてもよい（キーからは落とす）が、書式は検査する。
    /// 数値でない手数、`moves` 付き、余分なトークンは `InvalidSfen` になる
    pub sfen: String,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BookHandleInput {
    pub handle: BookHandle,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WalkBookLinesInput {
    /// 辿り始める定跡と局面。
    ///
    /// **`handle` と `sfen` を自前で並べず、引く側と同じ型を持つ。** 正規化の関数
    /// （`resolve_lookup`）がこの型しか受けないので、鍵を作らずに辿り始める書き方が
    /// 書きにくくなる。
    ///
    /// **ただし型の壁を立てているのは flatten ではない。** 辿る側へ生の SFEN が
    /// 渡らないのは `walk_lines(start: &BookKey, ..)` が鍵しか受けないからで、
    /// ここを2つの欄にばらしてもその壁は動かない。平らにしてあるのは、
    /// 線に出る JSON を `lookup_book_moves` と同じ形に保つため。
    #[serde(flatten)]
    pub position: LookupBookMovesInput,
    /// その局面の候補手（USI）。**`lookup_book_moves` が返したものを渡す。**
    ///
    /// 定跡に無い手を混ぜても失敗しない（1手で切れるだけ）。仕事の量は
    /// この本数に比例するので、局面の候補手の数を超えるものを渡さないこと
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

    /// `standard_book.db.bak` のような多重拡張子は最後だけを見る。
    #[test]
    fn uses_only_the_last_extension() {
        assert_eq!(format_of("/books/standard.db.bak"), None);
        assert_eq!(
            format_of("/books/standard.bak.db").unwrap(),
            BookFormat::YaneuraouDb
        );
    }
}
