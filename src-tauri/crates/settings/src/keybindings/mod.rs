//! キーの割り当てのファイル（`keybindings.json`）の読み書き。
//!
//! 項目の `command` と `key` の内容は検査しない。検査はフロントエンドが実行する。

pub mod contents;
pub mod edit;
pub mod location;

#[cfg(test)]
mod tests;
