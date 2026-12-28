//! 局面検索のイベントの発行。発行に失敗した場合のログの出力と、ログの間隔の制限を隠蔽する。
//! 局面検索のコードは、`AppHandle` の `emit` を直接呼び出さない（`src-tauri/tests/source_checks/search_emits_are_logged.rs`）。

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;

use serde::Serialize;
use tauri::{Emitter, Runtime};

use crate::engine::logging::EMIT_WARN_INTERVAL;

const LOGT: &str = "obs_shogi::search::emit";

static LAST_LOGGED: Mutex<Option<HashMap<&'static str, Instant>>> = Mutex::new(None);

/// `event` を全部のウィンドウに発行する。
///
/// 発行に失敗しても、エラーを返さない。イベントの名前と失敗の理由をログに出力する。
/// ログへの出力は、イベントの名前ごとに `EMIT_WARN_INTERVAL` に1回までにする。
pub(crate) fn emit<R: Runtime, S: Serialize + Clone>(
    app: &impl Emitter<R>,
    event: &'static str,
    payload: S,
) {
    let Err(e) = app.emit(event, payload) else {
        return;
    };
    let Ok(mut last) = LAST_LOGGED.lock() else {
        log::warn!(target: LOGT, "emit failed event={event}: {e}");
        return;
    };
    if takes_turn(last.get_or_insert_with(HashMap::new), event, Instant::now()) {
        log::warn!(target: LOGT, "emit failed event={event}: {e}");
    }
}

fn takes_turn(
    last: &mut HashMap<&'static str, Instant>,
    event: &'static str,
    now: Instant,
) -> bool {
    match last.get(event) {
        Some(at) if now.duration_since(*at) < EMIT_WARN_INTERVAL => false,
        _ => {
            last.insert(event, now);
            true
        }
    }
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
