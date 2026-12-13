//! 利用者が選んだ AI の置き場（`ai_root`）。
//!
//! **ワークスペースとは別の場所。** root 配下の検査は掛からないので、
//! ここへ作るものの名前は `fs::path` の規則で自分で弾く。

pub mod commands;
pub mod dir;
pub mod engines;
pub mod profile;
pub mod scan;

/// 利用者が置いたものでない、OS とツールが置くファイルか。エンジン・評価関数・定跡の候補に出さない。
///
/// macOS は `.DS_Store` を、外付けや共有のフォルダでは `._nn.bin` のような付随ファイルを置き、
/// Windows のエクスプローラは `desktop.ini` と `Thumbs.db` を置く。評価関数の候補は拡張子で絞らないので、
/// 除かないと候補に並び、`nn.bin` の無いフォルダでは並びの先頭として自動で選ばれる。
/// ワークスペースのツリーと違い、ドットで始まる名前は全部除く（AI のフォルダに利用者が置く
/// ファイルは配布物で、ドットで始まる評価関数や定跡は無い）
pub(crate) fn is_os_or_tool_file(name: &str) -> bool {
    const WINDOWS_SHELL_FILES: [&str; 2] = ["desktop.ini", "thumbs.db"];
    name.starts_with('.') || WINDOWS_SHELL_FILES.contains(&name.to_lowercase().as_str())
}
