//! 全部の Tauri コマンドが共有する値（`AppState`）。値を作成する順序と、相互の接続を隠蔽する。

use std::sync::Arc;

use super::engines::Engines;
use super::events::AnalysisEvents;
use super::game::session::Games;
use super::probe::Prober;
use super::process::Processes;
use super::search_turn::SearchTurn;

/// Tauri の `State` に登録する値
pub struct AppState {
    /// 全部の機能が起動した、エンジンのプロセスの記録。アプリに1つだけある
    pub processes: Arc<Processes>,
    /// 検討と詰み探索のイベントの送信先
    pub analysis_events: AnalysisEvents,
    pub search_turn: SearchTurn,
    pub games: Games,
    pub prober: Prober,
}

impl AppState {
    pub fn new() -> Self {
        let processes = Arc::new(Processes::new());
        let engines = Engines::new(Arc::clone(&processes));
        let analysis_events = AnalysisEvents::default();
        Self {
            processes,
            search_turn: SearchTurn::new(engines.clone(), analysis_events.clone()),
            analysis_events,
            games: Games::new(engines.clone()),
            prober: Prober::new(engines),
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}
