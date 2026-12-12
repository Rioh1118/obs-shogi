//! Tauri コマンドの入口（解析）。
//!
//! **`EngineBridge` と同じファイルに置かない。** ここは `AppState` を受け取る
//! アダプタで、`AppState` は `EngineBridge` を持つ。同居させると
//! 「facade が state を知り、state が facade を知る」という環になる。
//!
//! ここがやるのは `AppState` から持ち物を取り出して渡すことだけ。
//! **判断を書かない**——書くと、同じ判断が `EngineBridge` 側にもできる。

use crate::engine::analysis_events::{AnalysisEvent, AnalysisEventSink};
use crate::engine::analysis_start::StartInput;
use crate::engine::analyzer::Request;
use crate::engine::logging::{LogThrottle, EMIT_WARN_INTERVAL};
use crate::engine::state::AppState;
use crate::engine::types::*;
use std::sync::Mutex;
use tauri::Emitter;

const LOGT: &str = "obs_shogi::engine::commands::analysis";

/// 解析の出来事を webview へ流す宛先
pub struct TauriAnalysisEvents {
    app: tauri::AppHandle,
    /// `analysis-update` は毎秒何十本も流れるので、失敗の記録を絞る
    emit_warn: Mutex<LogThrottle>,
}

impl TauriAnalysisEvents {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self {
            app,
            emit_warn: Mutex::new(LogThrottle::new(EMIT_WARN_INTERVAL)),
        }
    }
}

impl AnalysisEventSink for TauriAnalysisEvents {
    fn emit(&self, event: AnalysisEvent) {
        let emitted = match event {
            AnalysisEvent::Update(update) => self.app.emit("analysis-update", update),
            AnalysisEvent::Complete(update) => self.app.emit("analysis-complete", update),
            AnalysisEvent::EngineExited(exited) => self.app.emit("engine-exited", exited),
            AnalysisEvent::EngineUnresponsive(unresponsive) => {
                self.app.emit("engine-unresponsive", unresponsive)
            }
            AnalysisEvent::EngineAnswered(answered) => self.app.emit("engine-answered", answered),
            AnalysisEvent::MateUpdate(update) => self.app.emit("mate-search-update", update),
            AnalysisEvent::MateFinished(finished) => {
                self.app.emit("mate-search-finished", finished)
            }
            AnalysisEvent::MateEngineEnded => self.app.emit("mate-search-engine-ended", ()),
        };
        if let Err(e) = emitted {
            if self.emit_warn.lock().is_ok_and(|mut w| w.allow()) {
                log::warn!(target: LOGT, "emit failed: {e}");
            }
        }
    }
}

// === Tauriコマンド定義 ===

/// 解析用のエンジンを起こし、設定を送って `readyok` まで待つ。失敗は種類つきで返す。
///
/// 評価関数と定跡は**パスで**受ける。どの USI の名前で送るかは Rust が申告から決める
/// （`binding::bind`）。`values` は利用者の値
#[tauri::command]
pub async fn start_analysis_engine(
    state: tauri::State<'_, AppState>,
    engine_path: String,
    values: Vec<SetOptionValue>,
    eval_path: Option<String>,
    book: Option<BookChoice>,
    request: Request,
) -> Result<StartOutcome, StartFailure> {
    let input = StartInput {
        values,
        eval_path,
        book,
    };
    state
        .bridge
        .start_analysis_engine_impl(engine_path, input, request)
        .await
}

#[tauri::command]
pub async fn shutdown_engine(
    state: tauri::State<'_, AppState>,
    request: Request,
) -> Result<(), String> {
    state.bridge.shutdown_engine_impl(request).await
}

#[tauri::command]
pub async fn set_position(
    state: tauri::State<'_, AppState>,
    position: String,
) -> Result<(), String> {
    state.bridge.set_position_impl(position).await
}

#[tauri::command]
pub async fn start_infinite_analysis(
    state: tauri::State<'_, AppState>,
) -> Result<String, StartRefusal> {
    state.bridge.start_infinite_analysis_impl().await
}

#[tauri::command]
pub async fn analyze_with_time(
    state: tauri::State<'_, AppState>,
    time_seconds: u64,
) -> Result<AnalysisResult, String> {
    state.bridge.analyze_with_time_impl(time_seconds).await
}

#[tauri::command]
pub async fn analyze_with_depth(
    state: tauri::State<'_, AppState>,
    depth: u32,
) -> Result<DepthOutcome, String> {
    state.bridge.analyze_with_depth_impl(depth).await
}

#[tauri::command]
pub async fn stop_analysis(
    state: tauri::State<'_, AppState>,
    session_id: Option<String>,
    by: Option<String>,
) -> Result<StopOutcome, String> {
    state.bridge.stop_analysis_impl(session_id, by).await
}

#[tauri::command]
pub async fn get_analysis_result(
    state: tauri::State<'_, AppState>,
    session_id: String,
) -> Result<Option<AnalysisResult>, String> {
    state.bridge.get_analysis_result_impl(session_id).await
}

#[tauri::command]
pub async fn get_last_result(
    state: tauri::State<'_, AppState>,
) -> Result<Option<AnalysisResult>, String> {
    state.bridge.get_last_result_impl().await
}

#[tauri::command]
pub async fn get_analysis_status(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<AnalysisStatus>, String> {
    state.bridge.get_analysis_status_impl().await
}

/// 現局面の詰み探索を始める。**検討の探索を先に中断し、検討のエンジンは落とさない。** 詰将棋エンジンは
/// 検討とは別のプロセスで動く（`docs/spec/features/mate-search.md` の AC-M5）。
///
/// `position` は `set_position` と同じ綴り。`limit_ms` を省くと無制限。返すのは探索の番号で、
/// `mate-search-update` と `mate-search-finished` に載る
#[tauri::command]
pub async fn start_mate_search(
    state: tauri::State<'_, AppState>,
    engine_path: String,
    values: Vec<SetOptionValue>,
    eval_path: Option<String>,
    book: Option<BookChoice>,
    position: String,
    limit_ms: Option<u64>,
) -> Result<String, MateStartFailure> {
    let input = StartInput {
        values,
        eval_path,
        book,
    };
    state
        .bridge
        .start_mate_search_impl(&engine_path, &input, position, limit_ms)
        .await
}

/// 詰み探索を中止する。結論（`mate-search-finished` の `cancelled`）を流し終えてから返る。
/// 走っていなければ何もしない
#[tauri::command]
pub async fn stop_mate_search(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.bridge.stop_mate_search_impl().await;
    Ok(())
}
