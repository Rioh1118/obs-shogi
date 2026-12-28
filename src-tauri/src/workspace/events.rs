//! ワークスペースの監視が画面に発行するイベントの名前。

/// ワークスペースの棋譜またはフォルダの構成が、画面に渡したファイルツリーから変わったことを通知するイベントの名前。
///
/// ペイロードはない。監視は変更の一部を通知しない場合があるので、受信する側は、ファイルツリーの全体を取得し直す。
pub const EVT_WORKSPACE_CHANGED: &str = "workspace-changed";

/// 監視の状態（`WatchStatus`）が変わった可能性があることを通知するイベントの名前。
///
/// ペイロードはない。受信する側は、`workspace_watch_status` で状態を取得する。
pub const EVT_WORKSPACE_WATCH_CHANGED: &str = "workspace-watch-changed";
