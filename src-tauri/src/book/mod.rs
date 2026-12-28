//! 定跡のファイルを開いて、局面の指し手を検索する。
//!
//! 定跡の形式の違い、開いた定跡の管理、大きさの上限を隠蔽する。
//! フロントエンドは `commands` の Tauri コマンドだけを使用する。

// TODO(#399): `book/` のモジュールの間の依存の方向は、`src-tauri/tests/source_checks/layering.rs` の検査の対象ではない。
pub mod commands;
pub(crate) mod error;
mod formats;
mod open;
mod reader;
pub mod session;
mod sfen;
pub(crate) mod types;
pub(crate) mod walk;
mod yaneuraou_db;
mod yaneuraou_ybb;
