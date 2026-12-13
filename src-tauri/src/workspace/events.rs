//! ワークスペースについて画面へ流すイベント。
//!
//! TS 側が待ち受けるのは `src/entities/file-tree/api/events.ts`。
//! 綴りを変えるとイベントが誰にも届かなくなる。一致は `src/__tests__/workspaceWire.test.ts` が見る。

/// ワークスペースの中身が変わった（アプリの外で足した・消した・改名したものを含む）。
///
/// **中身は空。** 変わったパスを載せないのは、受け手が差分を当てずに全体を読み直すため。
/// 監視はイベントを取りこぼすことがあり（OS のバッファあふれ）、差分を当てる受け手は
/// 取りこぼした分だけ黙ってずれる。
pub const EVT_WORKSPACE_CHANGED: &str = "workspace-changed";

/// ワークスペースの監視が変化を拾えているか（`WatchStatus`）が変わったかもしれない。
///
/// **中身は空。** 受け手は `workspace_watch_status` で聞き直す。送るのは、監視を動かし終えたとき
/// （作れなかったときも）と、監視が初めてエラーを返したとき。
pub const EVT_WORKSPACE_WATCH_CHANGED: &str = "workspace-watch-changed";
