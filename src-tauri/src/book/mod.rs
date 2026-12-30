//! 定跡のファイルを開いて、局面の指し手を検索する。
//!
//! 定跡の形式の違い、開いた定跡の管理、大きさの上限を隠蔽する。
//! フロントエンドは `commands` の Tauri コマンドだけを使用する。

pub mod commands;
mod contents;
pub(crate) mod error;
#[cfg(test)]
mod fixtures;
mod open;
mod sfen;
pub mod state;
mod text;
pub(crate) mod types;
mod walk;
mod yaneuraou_db;
mod yaneuraou_ybb;
