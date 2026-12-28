//! 局面検索。ワークスペースの棋譜から索引を作成して、局面と一致する棋譜と手数を返す。
//!
//! このモジュールが隠蔽する内容は、索引の構造、棋譜の読み取りの方法、キャッシュの形式である。
//! フロントエンドは `commands` の Tauri コマンドと、`types` の `EVT_` で開始する名前のイベントだけを使用する。

// TODO(#399): `search/` のモジュールの間の依存の方向は、`src-tauri/tests/source_checks/layering.rs` の検査の対象ではない。
pub mod announce;
pub mod build;
pub mod cache;
pub mod commands;
pub(crate) mod emit;
pub mod index;
pub(crate) mod message;
pub mod position;
pub mod project_manager;
pub mod query_service;
pub mod read;
pub mod state;
pub mod store;
pub mod types;

#[cfg(test)]
mod hits_golden;
