//! 検討と詰み探索の Tauri コマンド。イベントを `tauri` で送る方法を隠蔽する。

use crate::engine::analysis::analyzer::Request;
use crate::engine::analysis::events::{AnalysisEvent, AnalysisEventSink};
use crate::engine::logging::{LogThrottle, EMIT_WARN_INTERVAL};
use crate::engine::start_input::StartInput;
use crate::engine::state::AppState;
use crate::engine::types::*;
use std::sync::Mutex;
use tauri::Emitter;

const LOGT: &str = "obs_shogi::engine::commands::analysis";

pub(crate) const EVT_ANALYSIS_UPDATE: &str = "analysis-update";
pub(crate) const EVT_ANALYSIS_COMPLETE: &str = "analysis-complete";
pub(crate) const EVT_ENGINE_EXITED: &str = "engine-exited";
pub(crate) const EVT_ENGINE_UNRESPONSIVE: &str = "engine-unresponsive";
pub(crate) const EVT_ENGINE_ANSWERED: &str = "engine-answered";
pub(crate) const EVT_MATE_SEARCH_UPDATE: &str = "mate-search-update";
pub(crate) const EVT_MATE_SEARCH_FINISHED: &str = "mate-search-finished";
pub(crate) const EVT_MATE_SEARCH_ENGINE_ENDED: &str = "mate-search-engine-ended";

/// 検討と詰み探索のイベントを、フロントエンドに送る値
pub struct TauriAnalysisEvents {
    app: tauri::AppHandle,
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
            AnalysisEvent::Update(update) => self.app.emit(EVT_ANALYSIS_UPDATE, update),
            AnalysisEvent::Complete(update) => self.app.emit(EVT_ANALYSIS_COMPLETE, update),
            AnalysisEvent::EngineExited(exited) => self.app.emit(EVT_ENGINE_EXITED, exited),
            AnalysisEvent::EngineUnresponsive(unresponsive) => {
                self.app.emit(EVT_ENGINE_UNRESPONSIVE, unresponsive)
            }
            AnalysisEvent::EngineAnswered(answered) => self.app.emit(EVT_ENGINE_ANSWERED, answered),
            AnalysisEvent::MateUpdate(update) => self.app.emit(EVT_MATE_SEARCH_UPDATE, update),
            AnalysisEvent::MateFinished(finished) => {
                self.app.emit(EVT_MATE_SEARCH_FINISHED, finished)
            }
            AnalysisEvent::MateEngineEnded => self.app.emit(EVT_MATE_SEARCH_ENGINE_ENDED, ()),
        };
        if let Err(e) = emitted {
            if self.emit_warn.lock().is_ok_and(|mut w| w.allow()) {
                log::warn!(target: LOGT, "emit failed: {e}");
            }
        }
    }
}

/// 検討のエンジンを起動して、`readyok` を待つ。`request` は、呼び出しのたびに大きくする番号である。
///
/// 評価関数と定跡はパスで受け取る。送るオプションの名前は、エンジンが返した定義から決定する。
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
        .analysis
        .start_analysis_engine(engine_path, input, request)
        .await
}

/// 検討のエンジンの使用を終了する。`request` は `start_analysis_engine` と共通の番号である。
#[tauri::command]
pub async fn shutdown_engine(
    state: tauri::State<'_, AppState>,
    request: Request,
) -> Result<(), String> {
    state.analysis.shutdown_engine(request).await;
    Ok(())
}

/// `position` の検討を開始して、セッションの識別子を返す。実行中の検討と詰み探索は停止する。
#[tauri::command]
pub async fn start_analysis(
    state: tauri::State<'_, AppState>,
    position: String,
) -> Result<String, StartRefusal> {
    state.analysis.start_analysis(position).await
}

/// 検討を停止する。`session_id` を省略すると、実行中のセッションを停止する。
#[tauri::command]
pub async fn stop_analysis(
    state: tauri::State<'_, AppState>,
    session_id: Option<String>,
    by: Option<String>,
) -> Result<StopOutcome, String> {
    state.analysis.stop_analysis(session_id, by).await
}

/// 検討の探索を停止して、詰み探索を開始する。`limit_ms` を省略すると、上限の時間はない。
///
/// 戻り値は探索の識別子で、`mate-search-update` と `mate-search-finished` のイベントに含まれる。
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
        .analysis
        .start_mate_search(&engine_path, &input, position, limit_ms)
        .await
}

/// 詰み探索を停止して、`mate-search-finished` のイベントを送ってから返る。
#[tauri::command]
pub async fn stop_mate_search(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.analysis.stop_mate_search().await;
    Ok(())
}
