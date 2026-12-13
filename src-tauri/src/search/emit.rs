//! 検索と索引が画面へイベントを送る関数。**送れなかったことをログに残す。**
//!
//! `search/` から画面へ送るのは全部ここを通す（`src-tauri/tests/search_emits_are_logged.rs`）。
//! 送れなかった回が残らないと、「警告が出ないのに検索に出てこない棋譜がある」と言われたときに、
//! 警告を作らなかったのか、作ったのに届かなかったのかを切り分けられない。

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;

use serde::Serialize;
use tauri::{Emitter, Runtime};

use crate::engine::logging::EMIT_WARN_INTERVAL;

const LOGT: &str = "obs_shogi::search::emit";

/// イベントごとの、最後に失敗をログに残した時刻
static LAST_LOGGED: Mutex<Option<HashMap<&'static str, Instant>>> = Mutex::new(None);

/// 画面へ送る。送れなければ、イベント名と理由をログに残す（同じイベントは `EMIT_WARN_INTERVAL` に1回）。
/// 送れなくても処理は止めない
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

/// `event` の失敗を `now` にログへ残してよいか。よければ時刻を記す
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
        // 別のイベントは止めない。進捗の失敗が、検索の終わりの失敗を隠さない
        assert!(takes_turn(&mut last, "b", t0 + EMIT_WARN_INTERVAL / 2));
        assert!(takes_turn(&mut last, "a", t0 + EMIT_WARN_INTERVAL));
    }
}
