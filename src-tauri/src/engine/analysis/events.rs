//! 検討と詰み探索が発行するイベントと、イベントを受信する値のトレイト。イベントの送信に `tauri` を使用する
//! ことを、`analysis` の他のモジュールから隠蔽する。

use crate::engine::types::{
    AnalysisUpdate, EngineAnswered, EngineExited, EngineUnresponsive, MateSearchFinished,
    MateSearchUpdate,
};

/// 検討と詰み探索が発行するイベント
#[derive(Debug, Clone)]
pub enum AnalysisEvent {
    Update(AnalysisUpdate),
    /// エンジンが自分で探索を完了した。停止した探索では発行しない
    Complete(AnalysisUpdate),
    /// 検討のエンジンのプロセスが自分で終了した。アプリが終了させた場合は発行しない
    EngineExited(EngineExited),
    /// 検討のエンジンに指示が届かなくなった
    EngineUnresponsive(EngineUnresponsive),
    /// 検討のエンジンが、`stop` に遅れて `bestmove` を返した
    EngineAnswered(EngineAnswered),
    MateUpdate(MateSearchUpdate),
    MateFinished(MateSearchFinished),
    /// 使用していない詰将棋エンジンを終了させた
    MateEngineEnded,
}

/// イベントを受信する値
pub trait AnalysisEventSink: Send + Sync + 'static {
    /// 1つのイベントを受信する。tokio のタスクから同期で呼び出されるので、実装は待たないで返る。失敗は、
    /// 呼び出し側に返さない。
    fn emit(&self, event: AnalysisEvent);
}

/// 全部のイベントを破棄する値。`AnalysisCoordinator::set_events` を呼び出すまで使用する
#[derive(Debug)]
pub struct DiscardAnalysisEvents;

impl AnalysisEventSink for DiscardAnalysisEvents {
    fn emit(&self, _event: AnalysisEvent) {}
}
