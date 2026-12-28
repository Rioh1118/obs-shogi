//! ワークスペースの Tauri コマンド。画面から受け取ったパスと名前の検査を隠蔽する。
//!
//! 全部のコマンドが、この階層で `validate_under_root` を呼び出す（`src-tauri/tests/source_checks/root_guard.rs`）。

pub mod entry;
pub mod headers;
pub mod kifu;
pub mod mv;
pub mod tree;
