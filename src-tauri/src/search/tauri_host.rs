//! Tauri による、イベントの発行、キャッシュの保存先、ワークスペースの監視。
//! 発行に失敗した場合のログの出力と、ログの間隔の制限を隠蔽する。

use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::mpsc::UnboundedSender;

use crate::engine::logging::EMIT_WARN_INTERVAL;
use crate::search::events::{EventSink, SearchEvent};
use crate::search::indexing::host::IndexHost;
use crate::search::types::{
    EVT_INDEX_PROGRESS, EVT_INDEX_STATE, EVT_INDEX_WARN, EVT_SEARCH_BEGIN, EVT_SEARCH_CHUNK,
    EVT_SEARCH_END, EVT_SEARCH_ERROR,
};
use crate::storage::{app_cache, BlobStore};
use crate::workspace::watch::{ChangedPaths, WorkspaceWatch};

/// 全部のウィンドウに発行する。発行に失敗した場合は、イベントの名前と理由をログに出力する。
/// ログへの出力は、イベントの名前ごとに `EMIT_WARN_INTERVAL` に1回までにする。
impl EventSink for AppHandle {
    fn emit(&self, event: SearchEvent) {
        match event {
            SearchEvent::IndexState(payload) => emit(self, EVT_INDEX_STATE, payload),
            SearchEvent::IndexProgress(payload) => emit(self, EVT_INDEX_PROGRESS, payload),
            SearchEvent::IndexWarn(payload) => emit(self, EVT_INDEX_WARN, payload),
            SearchEvent::Begin(payload) => emit(self, EVT_SEARCH_BEGIN, payload),
            SearchEvent::Chunk(payload) => emit(self, EVT_SEARCH_CHUNK, payload),
            SearchEvent::End(payload) => emit(self, EVT_SEARCH_END, payload),
            SearchEvent::Error(payload) => emit(self, EVT_SEARCH_ERROR, payload),
        }
    }
}

impl IndexHost for AppHandle {
    fn cache(&self) -> Result<Box<dyn BlobStore>, String> {
        match app_cache(self, "index") {
            Ok(store) => Ok(Box::new(store)),
            Err(e) => Err(e.to_string()),
        }
    }

    fn watch(&self, root: &Path) -> Result<(), String> {
        self.state::<WorkspaceWatch>().start(self, root)
    }

    fn feed(&self, root: &Path, changed: UnboundedSender<ChangedPaths>) -> bool {
        self.state::<WorkspaceWatch>().feed_index(root, changed)
    }
}

type LoggedAt = HashMap<&'static str, Instant>;

static LAST_LOGGED: Mutex<Option<LoggedAt>> = Mutex::new(None);

fn emit(app: &AppHandle, event: &'static str, payload: impl Serialize + Clone) {
    let Err(e) = Emitter::emit(app, event, payload) else {
        return;
    };
    let mut last = LAST_LOGGED.lock();
    if takes_turn(last.get_or_insert_default(), event, Instant::now()) {
        log::warn!("[search] イベント {event} を発行できない: {e}");
    }
}

fn takes_turn(last: &mut LoggedAt, event: &'static str, now: Instant) -> bool {
    let held_back = last
        .get(event)
        .is_some_and(|at| now.duration_since(*at) < EMIT_WARN_INTERVAL);
    if !held_back {
        last.insert(event, now);
    }
    !held_back
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_failure_of_each_event_is_logged_then_held_back_for_the_interval() {
        let mut last = HashMap::new();
        let t0 = Instant::now();

        assert!(takes_turn(&mut last, "a", t0));
        assert!(!takes_turn(&mut last, "a", t0 + EMIT_WARN_INTERVAL / 2));
        assert!(takes_turn(&mut last, "b", t0 + EMIT_WARN_INTERVAL / 2));
        assert!(takes_turn(&mut last, "a", t0 + EMIT_WARN_INTERVAL));
    }
}
