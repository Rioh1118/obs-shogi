//! 局面検索がフロントエンドと送受信する型と、イベントの名前。
//!
//! プロパティの名前は、serde が camelCase に変換した名前になる。TypeScript の宣言は
//! `src/entities/search/api/` にある。両方の一致は `src/__tests__/searchWire.test.ts` が検査する。

use serde::{Deserialize, Serialize};

use crate::search::message::{path_for_screen, ScreenMessage};

pub const EVT_INDEX_STATE: &str = "position-index-state";
pub const EVT_INDEX_PROGRESS: &str = "position-index-progress";
pub const EVT_INDEX_WARN: &str = "position-index-warn";
pub const EVT_SEARCH_BEGIN: &str = "position-search-begin";
pub const EVT_SEARCH_CHUNK: &str = "position-search-chunk";
pub const EVT_SEARCH_END: &str = "position-search-end";
pub const EVT_SEARCH_ERROR: &str = "position-search-error";

/// 1回の検索の識別子。アプリのプロセスの中で一意である。
pub type RequestId = u64;

/// 棋譜のファイルの識別子。1から開始する。パスは `FileTable` が保持する。
///
/// 索引を作成し直すと、同じファイルに別の値を割り当てる場合がある。
pub type FileId = u32;

/// ファイルの世代。ファイルの内容を読み取り直した場合と、ファイルを削除済みにした場合に増える。全件の構築で、
/// 最初の値に戻る。
///
/// `Occurrence` の値が `FileEntry` の値と異なる場合、その `Occurrence` は古い内容の局面で、検索の結果に含めない。
pub type Gen = u32;

/// 1つの棋譜の中の局面の識別子。別の棋譜の `NodeId` とは比較できない。
pub type NodeId = u32;

/// 索引に登録した、1つの棋譜のファイル。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub file_id: FileId,
    pub path: String,
    pub deleted: bool,
    /// 索引を作成できたかどうか。`false` の場合、このファイルの局面は検索の結果に含まれない。
    ///
    /// 指し手がない棋譜は、追加する局面がないが、`true` である。
    pub indexed: bool,
    #[serde(rename = "gen")]
    pub r#gen: Gen,
}

/// 検索の結果に含まれるファイルの、識別子と絶対パスの対応。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePathEntry {
    pub file_id: FileId,
    pub abs_path: String,
}

/// 画面に発行する、索引の状態。
///
/// `store::snapshot::IndexState` とは別の型である。全件の構築に失敗した場合は、
/// 索引の状態が `Building` のまま、画面には `Empty` を発行する。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum IndexState {
    Empty,
    Restoring,
    Building,
    Ready,
    Updating,
}

/// `EVT_INDEX_STATE` のペイロード。`IndexStatePayload::of` で作成する。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatePayload {
    pub state: IndexState,
    pub dirty_count: u32,
    /// 索引を作成できた棋譜の数。
    ///
    /// `total_files` との差が、検索の結果に含まれない棋譜の数になるのは、`state` が `Ready` の場合だけである。
    /// `Building` と `Updating` では、差にまだ処理していない棋譜を含む。
    pub indexed_files: u32,
    pub total_files: u32,
    /// 最後の走査が失敗したかどうか。`true` の場合、`dirty_count` の0は差分がないことを意味しない。
    pub scan_failed: bool,
    /// 走査は完了したが、読み取れなかった場所があるかどうか
    pub partially_unreadable: bool,
}

impl IndexStatePayload {
    /// 件数を0、フラグを `false` にしたペイロードを返す。0と `false` ではない値は、他のメソッドで設定する。
    pub fn of(state: IndexState, total_files: u32) -> Self {
        Self {
            state,
            dirty_count: 0,
            indexed_files: 0,
            total_files,
            scan_failed: false,
            partially_unreadable: false,
        }
    }

    /// 索引を作成できた棋譜の数を設定する。
    ///
    /// `n` が `total_files` より大きい場合は、パニックしないで、`total_files` に変更して、エラーのログを出力する。
    pub fn indexed(mut self, n: u32) -> Self {
        let n = if n > self.total_files {
            log::error!(
                "[announce] 索引済み {n} が対象 {} を超えている。数える順を確認すること",
                self.total_files
            );
            self.total_files
        } else {
            n
        };
        self.indexed_files = n;
        self
    }

    /// まだ索引に適用していない差分の数を設定する。数を取得できなかった場合は、0を渡さないで、`scan_failed` を設定する。
    pub fn dirty(mut self, n: u32) -> Self {
        self.dirty_count = n;
        self
    }

    pub fn scan_failed(mut self, yes: bool) -> Self {
        self.scan_failed = yes;
        self
    }

    pub fn partially_unreadable(mut self, yes: bool) -> Self {
        self.partially_unreadable = yes;
        self
    }
}

/// 索引の準備が完了していない場合の、検索の開始の方法。
///
/// 現在は、どちらの値でも、準備の完了を待たないで検索する。
// TODO(#395): このプロパティを残すか、`WaitForClean` の待機を実装するかを決定する。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Consistency {
    BestEffort,
    WaitForClean,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPositionInput {
    /// 検索する局面。形式は `position_key_from_sfen` が受け付ける文字列である。
    // TODO(#236): 定跡の検索と、受け付ける文字列の範囲を統一するかどうかを決定する。
    pub sfen: String,
    pub consistency: Consistency,
    /// 1つの `EVT_SEARCH_CHUNK` に含めるヒットの数の上限。1から10,000の範囲の外の値は、範囲の端の値にする
    pub chunk_size: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPositionOutput {
    pub request_id: RequestId,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelSearchInput {
    pub request_id: RequestId,
}

/// 棋譜の分岐の位置で、変化に進んだことを表す値。
#[derive(Debug, Copy, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForkPointer {
    /// 変化の最初の手の手数
    pub te: u32,
    /// 同じ手数の変化の中の、0から開始する番号。画面は1を加算した番号を表示する
    pub fork_index: u32,
}

/// 1つの局面が現れる、棋譜と位置。
#[derive(Debug, Copy, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct Occurrence {
    pub file_id: FileId,
    /// この値を作成した時点のファイルの世代。現在の世代は `FileEntry` が保持する
    #[serde(rename = "gen")]
    pub r#gen: Gen,
    pub node_id: NodeId,
}

/// 棋譜の中の位置。開始局面からの手数と、その位置までに進んだ変化で表す。
///
/// 索引を作成した時点の棋譜の内容に対する値である。その後に棋譜が編集されると、別の局面を指す場合がある。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorLite {
    pub tesuu: u32,
    /// `te` が `tesuu` 以下の変化だけを、`te` の昇順で格納する
    pub fork_pointers: Vec<ForkPointer>,
}

impl CursorLite {
    /// 開始局面の位置を返す。
    pub fn root() -> Self {
        Self {
            tesuu: 0,
            fork_pointers: vec![],
        }
    }
}

/// 検索の結果の1件。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionHit {
    pub occ: Occurrence,
    pub cursor: CursorLite,
}

/// `EVT_SEARCH_BEGIN` のペイロード。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchBeginPayload {
    pub request_id: RequestId,
    /// 検索を開始した時点で、索引の状態が `Ready` ではなかったかどうか。`true` の場合、
    /// 結果が最新ではない可能性がある
    pub stale: bool,
}

/// `EVT_SEARCH_CHUNK` のペイロード。1回の検索で、複数回発行する。
///
/// `files` は、`chunk` のヒットの全部の `FileId` のパスを、重複なしで含む。
/// 前のイベントで発行したパスも、もう一度含める。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchChunkPayload {
    pub request_id: RequestId,
    pub chunk: Vec<PositionHit>,
    pub files: Vec<FilePathEntry>,
}

/// `EVT_SEARCH_END` のペイロード。
///
/// 中止した検索でも発行する場合があるので、全部のヒットを発行したことを意味しない。
/// 失敗した検索では発行しない。発行する条件は `QueryService::start_search` に記載している。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchEndPayload {
    pub request_id: RequestId,
}

/// `EVT_SEARCH_ERROR` のペイロード。
///
/// `Deserialize` を実装しない。文字列から `ScreenMessage` を作成できると、`for_screen` を経由しない文を含められるためである。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchErrorPayload {
    pub request_id: RequestId,
    /// 失敗の理由。局面の文字列を読み取れない場合は、英語の文になる。
    // TODO(#398): 局面の文字列を読み取れない場合の、画面に表示する日本語の文を決定する。
    // TODO(#457): 空白がない長い文を、画面で折り返すかどうかを決定する。
    pub message: ScreenMessage,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenProjectInput {
    pub root_dir: String,
}

/// `open_project` の戻り値。`total_files` は、復元した索引、または走査の結果の、棋譜の数である。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenProjectOutput {
    pub total_files: u32,
}

/// `EVT_INDEX_PROGRESS` のペイロード。
///
/// 全件の構築では、完了の時点に、`current_path` が空で、`done_files` が `total_files` と等しい値を1回発行する。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgressPayload {
    pub current_path: String,
    pub done_files: u32,
    pub total_files: u32,
}

/// `EVT_INDEX_WARN` の警告の対象。画面は、`Place` の警告を `File` の警告より先に表示する。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IndexWarnKind {
    /// ワークスペース、または読み取れなかった場所
    Place,
    /// 1つの棋譜
    File,
}

/// `EVT_INDEX_WARN` のペイロード。索引を作成している間に発生した、1件の問題を表す。
///
/// 棋譜の一部だけを索引に追加した場合も発行するので、棋譜の全体が索引にないことを意味しない。
/// `IndexWarnPayload::place` または `IndexWarnPayload::file` で作成する。
/// `Deserialize` を実装しない理由は、`SearchErrorPayload` と同じである。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexWarnPayload {
    pub kind: IndexWarnKind,
    /// 警告の対象のパス。場所が分からない場合は空の文字列である
    pub path: String,
    pub message: ScreenMessage,
}

impl IndexWarnPayload {
    /// 場所についての警告を作成する。`path` は `path_for_screen` で変換する。
    pub fn place(path: impl Into<String>, message: ScreenMessage) -> Self {
        Self {
            kind: IndexWarnKind::Place,
            path: path_for_screen(path),
            message,
        }
    }

    /// 1つの棋譜についての警告を作成する。`path` は `path_for_screen` で変換する。
    pub fn file(path: impl Into<String>, message: ScreenMessage) -> Self {
        Self {
            kind: IndexWarnKind::File,
            path: path_for_screen(path),
            message,
        }
    }
}
