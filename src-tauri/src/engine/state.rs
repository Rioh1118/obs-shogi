//! 全部の Tauri コマンドが共有する値（`AppState`）。レジストリ、プール、検討、対局、エンジンの情報の
//! 取得を作成する順序と、相互の接続を隠蔽する。

use std::sync::Arc;

use super::analysis::coordinator::AnalysisCoordinator;
use super::game::manager::GameManager;
use super::pool::{EnginePool, Lender};
use super::probe::EngineProber;
use super::registry::EngineRegistry;

/// Tauri の `State` に登録する値。`registry` は、検討、詰み探索、対局、エンジンの情報の取得が共有する、
/// アプリに1つだけのレジストリである。
pub struct AppState {
    pub analysis: Arc<AnalysisCoordinator>,
    pub registry: Arc<EngineRegistry>,
    pub games: Arc<GameManager>,
    pub prober: Arc<EngineProber>,
}

impl AppState {
    /// 全部の値を作成して、検討のエンジンを対局に貸す処理（`Lender`）をプールに設定する。
    pub fn new() -> Self {
        let registry = Arc::new(EngineRegistry::new());
        let pool = Arc::new(EnginePool::new(Arc::clone(&registry)));
        let analysis = Arc::new(AnalysisCoordinator::new(
            Arc::clone(&registry),
            Arc::clone(&pool),
        ));
        let lender: Arc<dyn Lender> = Arc::clone(&analysis) as Arc<dyn Lender>;
        pool.set_lender(Arc::downgrade(&lender));
        Self {
            analysis,
            games: Arc::new(GameManager::new(Arc::clone(&pool))),
            prober: Arc::new(EngineProber::new(Arc::clone(&registry))),
            registry,
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}
