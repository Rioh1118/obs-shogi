use std::sync::Arc;

use tauri::AppHandle;

use crate::search::project_manager::ProjectManager;
use crate::search::query_service::QueryService;
use crate::search::store::index_store::IndexStore;

/// 局面検索の Tauri コマンドが共有する値。アプリのプロセスに1つだけ作成して、Tauri の `manage` に渡す。
///
/// `query` は、`new` に渡した `store` と同じ索引を検索する。
pub struct SearchState {
    pub store: Arc<IndexStore>,
    pub query: Arc<QueryService>,
    pub project: Arc<ProjectManager>,
}

impl SearchState {
    pub fn new(store: Arc<IndexStore>) -> Self {
        let query = Arc::new(QueryService::new(store.clone()));
        let project = Arc::new(ProjectManager::new());
        Self {
            store,
            query,
            project,
        }
    }

    /// 検索の結果のイベントを発行する `AppHandle` を設定する。
    ///
    /// 設定する前に `QueryService::start_search` を呼び出すと、検索を開始しないでエラーを返す。
    pub async fn set_app_handle(&self, handle: AppHandle) {
        self.query.set_app_handle(handle).await;
    }
}
