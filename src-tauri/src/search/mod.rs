//! 局面検索。ワークスペースの棋譜から索引を作成して、局面と一致する棋譜と手数を返す。
//!
//! このモジュールが隠蔽する内容は、索引の構造、棋譜の読み取りの方法、キャッシュの形式である。
//! フロントエンドは `commands` の Tauri コマンドと、`types` の `EVT_` で開始する名前のイベントだけを使用する。

pub mod cache;
pub mod catalog;
pub mod commands;
pub mod events;
#[cfg(test)]
mod hits_golden;
pub mod index;
pub mod indexing;
pub(crate) mod message;
pub mod position;
pub mod query;
pub mod read;
pub mod scan;
pub mod state;
pub mod status;
pub mod store;
mod tauri_host;
pub mod types;
pub mod warnings;
