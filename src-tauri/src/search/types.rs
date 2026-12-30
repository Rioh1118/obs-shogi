//! 局面検索がフロントエンドと送受信する型と、イベントの名前。
//!
//! プロパティの名前は、serde が camelCase に変換した名前になる。

use serde::{Deserialize, Serialize};

use crate::search::message::ScreenMessage;

pub const EVT_INDEX_STATE: &str = "position-index-state";
pub const EVT_INDEX_PROGRESS: &str = "position-index-progress";
pub const EVT_INDEX_WARN: &str = "position-index-warn";
pub const EVT_SEARCH_BEGIN: &str = "position-search-begin";
pub const EVT_SEARCH_CHUNK: &str = "position-search-chunk";
pub const EVT_SEARCH_END: &str = "position-search-end";
pub const EVT_SEARCH_ERROR: &str = "position-search-error";

/// 1回の検索の識別子。アプリのプロセスの中で一意である。
pub type RequestId = u64;

/// 棋譜のファイルの識別子。1から開始する。
///
/// 索引を作成し直すと、同じファイルに別の値を割り当てる場合がある。
pub type FileId = u32;

/// ファイルの世代。ファイルの内容を読み取り直した場合と、ファイルを削除済みにした場合に増える。全件の構築で、
/// 最初の値に戻る。
///
/// `Occurrence` の値がファイルの現在の世代と異なる場合、その `Occurrence` は古い内容の局面で、検索の結果に含めない。
pub type Gen = u32;

/// 1つの棋譜の中の局面の識別子。別の棋譜の `NodeId` とは比較できない。
pub type NodeId = u32;

/// 検索の結果に含まれるファイルの、識別子と絶対パスの対応。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct FilePathEntry {
    pub file_id: FileId,
    pub abs_path: String,
}

/// 索引の状態。
///
/// 検索は、`Ready` ではない場合に、結果が最新ではない可能性があることを発行する。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
pub enum IndexState {
    /// ワークスペースを開く前。索引の内容がない。全件の構築を開始できなかった場合も、画面にはこの値を発行する
    Empty,
    /// キャッシュから復元している。索引の内容がない
    Restoring,
    /// 全件を構築している。書き込みが完了した棋譜だけを検索できる
    Building,
    /// 索引が最新である
    Ready,
    /// 差分を取り込んでいる。差分を適用する前の内容で検索できる
    Updating,
}

#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchPositionInput {
    /// 検索する局面。形式は `position_key_from_sfen` が受け付ける文字列である。
    // TODO(#236): 定跡の検索と、受け付ける文字列の範囲を統一するかどうかを決定する。
    pub sfen: String,
    /// 1つの `EVT_SEARCH_CHUNK` に含めるヒットの数の上限。1から10,000の範囲の外の値は、範囲の端の値にする
    pub chunk_size: u32,
}

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchPositionOutput {
    pub request_id: RequestId,
}

#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct CancelSearchInput {
    pub request_id: RequestId,
}

/// 棋譜の分岐の位置で、変化に進んだことを表す値。
#[derive(Debug, Copy, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct ForkPointer {
    /// 変化の最初の手の手数
    pub te: u32,
    /// 同じ手数の変化の中の、0から開始する番号。画面は1を加算した番号を表示する
    pub fork_index: u32,
}

/// 1つの局面が現れる、棋譜と位置。
#[derive(Debug, Copy, Clone, Serialize, PartialEq, Eq, Hash, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct Occurrence {
    pub file_id: FileId,
    /// この値を作成した時点のファイルの世代
    #[serde(rename = "gen")]
    pub r#gen: Gen,
    pub node_id: NodeId,
}

/// 棋譜の中の位置。開始局面からの手数と、その位置までに進んだ変化で表す。
///
/// 索引を作成した時点の棋譜の内容に対する値である。その後に棋譜が編集されると、別の局面を指す場合がある。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct CursorLite {
    pub tesuu: u32,
    /// `te` が `tesuu` 以下の変化だけを、`te` の昇順で格納する
    pub fork_pointers: Vec<ForkPointer>,
}

/// 検索の結果の1件。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct PositionHit {
    pub occ: Occurrence,
    pub cursor: CursorLite,
}

/// `EVT_SEARCH_BEGIN` のペイロード。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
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
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchChunkPayload {
    pub request_id: RequestId,
    pub chunk: Vec<PositionHit>,
    pub files: Vec<FilePathEntry>,
}

/// `EVT_SEARCH_END` のペイロード。
///
/// 中止した検索でも発行する場合があるので、全部のヒットを発行したことを意味しない。
/// 失敗した検索では発行しない。発行する条件は `Searches::start` に記載している。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchEndPayload {
    pub request_id: RequestId,
}

/// `EVT_SEARCH_ERROR` のペイロード。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchErrorPayload {
    pub request_id: RequestId,
    /// 失敗の理由。局面の文字列を読み取れない場合は、英語の文になる。
    // TODO(#398): 局面の文字列を読み取れない場合の、画面に表示する日本語の文を決定する。
    // TODO(#457): 空白がない長い文を、画面で折り返すかどうかを決定する。
    pub message: ScreenMessage,
}

#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenProjectInput {
    pub root_dir: String,
}

/// `open_project` の戻り値。`total_files` は、復元した索引、または走査の結果の、棋譜の数である。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenProjectOutput {
    pub total_files: u32,
}

/// `EVT_INDEX_PROGRESS` のペイロード。
///
/// 全件の構築では、完了の時点に、`current_path` が空で、`done_files` が `total_files` と等しい値を1回発行する。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgressPayload {
    pub current_path: String,
    pub done_files: u32,
    pub total_files: u32,
}
