//! 局面検索が画面に発行するイベントと、その送信先。

use crate::search::status::IndexStatePayload;
use crate::search::types::{
    IndexProgressPayload, SearchBeginPayload, SearchChunkPayload, SearchEndPayload,
    SearchErrorPayload,
};
use crate::search::warnings::IndexWarnPayload;

/// 画面に発行する1つのイベント。
#[derive(Debug, Clone)]
pub enum SearchEvent {
    IndexState(IndexStatePayload),
    IndexProgress(IndexProgressPayload),
    IndexWarn(IndexWarnPayload),
    Begin(SearchBeginPayload),
    Chunk(SearchChunkPayload),
    End(SearchEndPayload),
    Error(SearchErrorPayload),
}

/// イベントの送信先。送信に失敗しても、エラーを返さない。
pub trait EventSink: Send + Sync {
    fn emit(&self, event: SearchEvent);
}
