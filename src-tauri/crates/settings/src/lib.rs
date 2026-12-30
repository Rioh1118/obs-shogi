//! アプリの設定のフォルダ（`app_config_dir`）の JSON のファイルの読み書き。
//!
//! ファイルごとに異なる、内容の形式、旧いバージョンの形式からの変換、読み取れないファイルの処理を隠蔽する。
//! 設定のフォルダのパスは、`commands` だけが取得して、他のモジュールの関数に渡す。

pub mod app;
pub mod commands;
mod json_file;
pub mod keybindings;
pub mod presets;
mod stored_names;
pub mod study;
pub mod updater;
