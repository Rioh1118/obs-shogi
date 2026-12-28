//! エンジンのフォルダ（`ai_root`）の読み取りと作成。エンジン、評価関数、定跡のファイルの配置の規則を隠蔽する。
//!
//! `ai_root` はワークスペースの外にあるので、ワークスペースのパスの検査（`validate_under_root`）を使用しない。

pub mod commands;
pub mod dir;
pub mod engines;
pub mod profile;
pub mod scan;

/// OS またはツールが作成したファイルの名前であるかどうかを返す。`.` で開始する名前は、全部が該当する。
///
/// macOS の Finder は `.DS_Store` を、macOS は拡張属性を保存できないボリュームに `._` で
/// 開始するファイルを、Windows のエクスプローラーは `desktop.ini` と `Thumbs.db` を作成する。
pub(crate) fn is_os_or_tool_file(name: &str) -> bool {
    const WINDOWS_SHELL_FILES: [&str; 2] = ["desktop.ini", "thumbs.db"];
    name.starts_with('.') || WINDOWS_SHELL_FILES.contains(&name.to_lowercase().as_str())
}
