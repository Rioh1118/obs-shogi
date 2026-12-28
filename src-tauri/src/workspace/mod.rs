//! ワークスペースの中の、棋譜とフォルダの操作と監視。設定の `root_dir` を基準にしたパスの検査を隠蔽する。

pub mod commands;
pub mod events;
pub mod guard;
pub mod headers;
pub mod record;
pub mod tree;
pub mod types;
pub mod watch;

#[cfg(test)]
#[path = "name_samples_tests.rs"]
mod name_samples_including_windows;
