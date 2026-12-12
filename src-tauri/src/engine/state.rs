//! Tauri コマンドが共有する持ち物。
//!
//! **解析にも対局にも属さない場所に置く。** 解析のファサードと同居させると、
//! 対局のコマンドがそこを `use` する一方で、そのファサードは `GameManager` を
//! 持つので**モジュールが環になる**。環があると「どちらが土台か」が言えず、
//! 片方を読むのにもう片方が要る。
//!
//! **ここはレイヤの上のほう**（`bridge` / `game` / `registry` を束ねる）。
//! 下のレイヤからここを参照しないこと（→ `tests/layering.rs`）。

use std::sync::Arc;

use super::bridge::EngineBridge;
use super::game::manager::GameManager;
use super::pool::{EnginePool, Lender};
use super::probe::EngineProber;
use super::registry::EngineRegistry;

/// Tauri の `State` に載せる持ち物。
///
/// **`registry` は1つを対局と解析で共有する。** 理由は `EngineRegistry` の doc。
pub struct AppState {
    pub bridge: Arc<EngineBridge>,
    pub registry: Arc<EngineRegistry>,
    pub games: Arc<GameManager>,
    /// プリセット編集が申告を取る経路
    pub prober: Arc<EngineProber>,
}

impl AppState {
    pub fn new() -> Self {
        let registry = Arc::new(EngineRegistry::new());
        let pool = Arc::new(EnginePool::new(Arc::clone(&registry)));
        let bridge = Arc::new(EngineBridge::new(Arc::clone(&registry), Arc::clone(&pool)));
        // 止まっている検討のエンジンを、同じ設定の対局へ貸す
        let lender: Arc<dyn Lender> = Arc::clone(&bridge) as Arc<dyn Lender>;
        pool.set_lender(Arc::downgrade(&lender));
        Self {
            bridge,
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
