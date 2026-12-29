use std::sync::Arc;

use crate::search::indexing::open::Indexer;
use crate::search::query::Searches;
use crate::search::store::index_store::IndexStore;

/// 局面検索の Tauri コマンドが共有する値。アプリのプロセスに1つだけ作成して、Tauri の `manage` に渡す。
pub struct SearchState {
    pub(super) indexer: Indexer,
    pub(super) searches: Arc<Searches>,
}

impl Default for SearchState {
    /// 空の索引と、その索引を準備する値、検索する値を作成する。
    fn default() -> Self {
        let store = Arc::<IndexStore>::default();
        Self {
            indexer: Indexer::new(store.clone()),
            searches: Arc::new(Searches::new(store)),
        }
    }
}
