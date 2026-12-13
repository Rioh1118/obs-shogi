//! 検討の出来事をどこへ流すか。宛先の trait（`AnalysisEventSink`）と、流す出来事の列。
//!
//! trait を決めるのは下のレイヤで、実装（`TauriAnalysisEvents`）は上の `commands::analysis` が持つ。
//! `coordinator` が `tauri` を知らずに済むのはこのため（`game::events` の `GameEventSink` と同じ形）。

use crate::engine::types::{
    AnalysisUpdate, EngineAnswered, EngineExited, EngineUnresponsive, MateSearchFinished,
    MateSearchUpdate,
};

/// 検討の側からフロントへ流す出来事
#[derive(Debug, Clone)]
pub enum AnalysisEvent {
    /// 途中経過
    Update(AnalysisUpdate),
    /// 頼んでいないのにエンジンが探索を終えた。`stop` に返った `bestmove` はこの値にならない
    Complete(AnalysisUpdate),
    /// こちらが落としていないのにプロセスが終わった
    EngineExited(EngineExited),
    /// 指示が通らなくなった
    EngineUnresponsive(EngineUnresponsive),
    /// `stop` に遅れて `bestmove` が返った
    EngineAnswered(EngineAnswered),
    /// 詰み探索の途中経過
    MateUpdate(MateSearchUpdate),
    /// 詰み探索が終わった
    MateFinished(MateSearchFinished),
    /// 詰将棋エンジンを使わないまま待ち切ったので落とした。次の詰み探索は起動から始まる
    MateEngineEnded,
}

/// 検討の出来事の宛先。実装は上のレイヤ（`commands::analysis`）に置く。下が `tauri` を知らない、を
/// 保つため（`GameEventSink` と同じ形）。
///
/// 実装が守る契約:
///
/// - `emit` は tokio のタスクから同期で呼ばれる。**待たずに返ること。** 止まると、同じワーカに
///   載っている検討の進行が止まる
/// - 宛先のロックを放してから呼ばれる（`AnalysisCoordinator::emit_to`）
/// - 失敗しても検討を止めない。扱いは実装側が決める
pub trait AnalysisEventSink: Send + Sync + 'static {
    /// 1件流す
    fn emit(&self, event: AnalysisEvent);
}

/// どこへも流さない宛先。`AnalysisCoordinator` の既定（`Option` にすると、宛先が無いことを
/// 進行のコードが知ることになる）
#[derive(Debug)]
pub struct DiscardAnalysisEvents;

impl AnalysisEventSink for DiscardAnalysisEvents {
    fn emit(&self, _event: AnalysisEvent) {}
}
