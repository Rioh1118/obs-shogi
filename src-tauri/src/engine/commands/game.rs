//! 対局の Tauri コマンド。イベントを `tauri` で送る方法と、拒否のログの制限を隠蔽する。

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use crate::engine::logging::{LogThrottle, EMIT_WARN_INTERVAL};

use tauri::Emitter;

use crate::engine::game::events::GameEventSink;
use crate::engine::game::types::GameEvent;
use crate::engine::state::AppState;

use crate::engine::game::types::{GameId, GameSettings, GameSnapshot, Side};

/// 対局を開始して、識別子を返す。エンジンの起動と `usinewgame` までを待つ。取り消す方法はない。
///
/// 最初の `game-event` のイベントは、このコマンドが返る前に送る。受信の登録は、呼び出す前に完了させる。
///
/// # エラー
///
/// 時間切れの説明は `TIMED_OUT` で開始する。エンジンのプロセスは残らない。
#[tauri::command]
pub async fn start_game(
    state: tauri::State<'_, AppState>,
    app: tauri::AppHandle,
    settings: GameSettings,
) -> Result<GameId, String> {
    state
        .games
        .start(
            Arc::new(TauriEvents {
                app,
                emit_warn: Mutex::new(LogThrottle::new(EMIT_WARN_INTERVAL)),
            }),
            settings,
        )
        .await
}

pub(crate) const EVT_GAME: &str = "game-event";

struct TauriEvents {
    app: tauri::AppHandle,
    emit_warn: Mutex<LogThrottle>,
}

impl GameEventSink for TauriEvents {
    fn emit(&self, event: GameEvent) {
        let kind = event.kind();
        let terminal = event.is_terminal();

        let Err(e) = self.app.emit(EVT_GAME, event) else {
            return;
        };

        if terminal {
            log::error!(
                target: "obs_shogi::engine::game",
                "emit failed kind={kind}: {e}; the game is over on this side. \
                 the app must resync with get_game_state"
            );
            return;
        }

        if self.emit_warn.lock().is_ok_and(|mut w| w.allow()) {
            log::warn!(target: "obs_shogi::engine::game", "emit failed kind={kind}: {e}");
        }
    }
}

const REJECTION_WARN_INTERVAL: Duration = Duration::from_secs(1);

const MAX_TRACKED_GAMES: usize = 24;

#[derive(Default)]
struct RejectionThrottles {
    per_game: HashMap<(&'static str, GameId), LogThrottle>,
    per_op: HashMap<&'static str, LogThrottle>,
    interval: Option<Duration>,
}

impl RejectionThrottles {
    fn interval(&self) -> Duration {
        self.interval.unwrap_or(REJECTION_WARN_INTERVAL)
    }

    fn allow(&mut self, op: &'static str, game_id: &GameId) -> bool {
        if !game_id.is_safe_to_retain() {
            return self.allow_by_op(op);
        }

        let key = (op, game_id.clone());
        if let Some(throttle) = self.per_game.get_mut(&key) {
            return throttle.allow();
        }
        if self.per_game.len() >= MAX_TRACKED_GAMES {
            self.per_game.retain(|_, throttle| !throttle.is_open());
        }
        if self.per_game.len() < MAX_TRACKED_GAMES {
            let interval = self.interval();
            return self
                .per_game
                .entry(key)
                .or_insert_with(|| LogThrottle::new(interval))
                .allow();
        }
        self.allow_by_op(op)
    }

    fn allow_by_op(&mut self, op: &'static str) -> bool {
        let interval = self.interval();
        self.per_op
            .entry(op)
            .or_insert_with(|| LogThrottle::new(interval))
            .allow()
    }
}

fn rejection_throttles() -> &'static Mutex<RejectionThrottles> {
    static THROTTLES: OnceLock<Mutex<RejectionThrottles>> = OnceLock::new();
    THROTTLES.get_or_init(Mutex::default)
}

fn rejection_line(op: &str, game_id: &GameId, error: &str) -> String {
    format!("{op} rejected game={game_id}: {error}")
}

fn log_rejection<T>(
    op: &'static str,
    game_id: &GameId,
    result: Result<T, String>,
) -> Result<T, String> {
    if let Err(e) = &result {
        let allowed = rejection_throttles()
            .lock()
            .is_ok_and(|mut throttles| throttles.allow(op, game_id));
        if allowed {
            log::warn!(target: "obs_shogi::engine::game", "{}", rejection_line(op, game_id, e));
        }
    }
    result
}

/// 人の対局者の指し手を決定する。合法手であるかどうかは検査しない。
#[tauri::command]
pub async fn submit_game_move(
    state: tauri::State<'_, AppState>,
    game_id: GameId,
    side: Side,
    usi_move: String,
) -> Result<(), String> {
    log_rejection(
        "submit_game_move",
        &game_id,
        state.games.submit_move(&game_id, side, usi_move).await,
    )
}

/// `moveDecided` のイベントに対して、対局を続行する裁定を返す。`moves` は、棋譜の開始局面からの全部の指し手である。
///
/// 指し手の数が上限を超えた場合は、終局にして `Ok` を返す。
#[tauri::command]
pub async fn continue_game(
    state: tauri::State<'_, AppState>,
    game_id: GameId,
    moves: Vec<String>,
) -> Result<(), String> {
    log_rejection(
        "continue_game",
        &game_id,
        state.games.continue_game(&game_id, moves).await,
    )
}

/// `moveDecided` のイベントに対して、終局の裁定を返す。`winner` を省略すると、引き分けになる。
#[tauri::command]
pub async fn end_game_by_rule(
    state: tauri::State<'_, AppState>,
    game_id: GameId,
    winner: Option<Side>,
    detail: Option<String>,
) -> Result<(), String> {
    log_rejection(
        "end_game_by_rule",
        &game_id,
        state.games.end_by_rule(&game_id, winner, detail).await,
    )
}

/// 人の対局者の投了で終局にする。
#[tauri::command]
pub async fn resign_game(
    state: tauri::State<'_, AppState>,
    game_id: GameId,
    side: Side,
) -> Result<(), String> {
    log_rejection(
        "resign_game",
        &game_id,
        state.games.resign(&game_id, side).await,
    )
}

/// 勝敗なしで終局にする。エンジンのプロセスは、`close_game` まで残る。
#[tauri::command]
pub async fn abort_game(state: tauri::State<'_, AppState>, game_id: GameId) -> Result<(), String> {
    log_rejection("abort_game", &game_id, state.games.abort(&game_id).await)
}

/// 対局を閉じて、エンジンのプロセスを待機させるか、終了させる。終局した対局でも、呼び出す必要がある。
///
/// # エラー
///
/// `the game is busy` で開始する説明の場合だけ、もう一度呼び出すと、閉じられる場合がある。その他のエラーは
/// `GameManager::close` と同じである。
#[tauri::command]
pub async fn close_game(state: tauri::State<'_, AppState>, game_id: GameId) -> Result<(), String> {
    log_rejection("close_game", &game_id, state.games.close(&game_id).await)
}

/// 現在の対局の状態を返す。イベントを受信できなかった場合の確認に使用する。
#[tauri::command]
pub async fn get_game_state(
    state: tauri::State<'_, AppState>,
    game_id: GameId,
) -> Result<GameSnapshot, String> {
    log_rejection(
        "get_game_state",
        &game_id,
        state.games.snapshot(&game_id).await,
    )
}

/// 開いている対局の識別子を返す。閉じる処理の途中の対局と、終局した対局を含む。
#[tauri::command]
pub async fn list_games(state: tauri::State<'_, AppState>) -> Result<Vec<GameId>, String> {
    Ok(state.games.ids().await)
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::time::Instant;

    use crate::engine::game::types::worst_game_id;
    use crate::engine::logging::LOG_FILE_BUDGET;

    fn id(value: &str) -> GameId {
        GameId::new(value.to_string())
    }

    fn quick() -> RejectionThrottles {
        RejectionThrottles {
            interval: Some(Duration::from_millis(20)),
            ..RejectionThrottles::default()
        }
    }

    fn flood(throttles: &mut RejectionThrottles, op: &'static str) {
        for n in 0..MAX_TRACKED_GAMES {
            throttles.allow(op, &id(&format!("junk{n}")));
        }
    }

    #[test]
    fn a_noisy_game_does_not_eat_another_games_first_line() {
        let mut throttles = RejectionThrottles::default();

        assert!(throttles.allow("continue_game", &id("a")));
        assert!(
            !throttles.allow("continue_game", &id("a")),
            "同じ組を絞れていない"
        );
        assert!(
            throttles.allow("continue_game", &id("b")),
            "別の対局の1件目を食っている"
        );
        assert!(
            throttles.allow("close_game", &id("a")),
            "別の操作の1件目を食っている"
        );
    }

    fn rejection_ops() -> std::collections::BTreeSet<&'static str> {
        const CALL: &str = concat!("log_rejection", "(");
        let source = include_str!("game.rs");
        let mut found = std::collections::BTreeSet::new();

        for (at, _) in source.match_indices(CALL) {
            let rest = source[at + CALL.len()..].trim_start();
            let op = rest
                .strip_prefix('"')
                .and_then(|rest| rest.split('"').next())
                .unwrap_or_else(|| panic!("`{CALL}` の実引数が文字列リテラルでない"));
            found.insert(op);
        }
        found
    }

    #[test]
    fn the_log_keeps_a_minimum_of_history_under_rejections() {
        const MIN_HISTORY: Duration = Duration::from_secs(30);

        let ops = rejection_ops();
        assert!(
            ops.len() >= 5,
            "`log_rejection` のコマンドを数えられていない: {ops:?}"
        );
        for used in ["submit_game_move", "close_game"] {
            assert!(ops.contains(used), "{used} というコマンドは無い: {ops:?}");
        }

        let game_id = worst_game_id();
        let worst = rejection_line(
            ops.iter()
                .max_by_key(|op| op.len())
                .expect("コマンドがある"),
            &game_id,
            &format!("unknown game: {game_id}"),
        );

        let intervals = MIN_HISTORY.as_nanos() / REJECTION_WARN_INTERVAL.as_nanos();
        let per_interval = (MAX_TRACKED_GAMES + ops.len()) as u128 * worst.len() as u128;
        assert!(
            per_interval * intervals <= LOG_FILE_BUDGET,
            "断りが出続けると {MIN_HISTORY:?} もたない\
             （1間隔 {per_interval} バイト、{} 行 × {} バイト）",
            MAX_TRACKED_GAMES + ops.len(),
            worst.len()
        );
    }

    #[test]
    fn the_frames_actually_fill_up() {
        let mut throttles = quick();
        flood(&mut throttles, "submit_game_move");

        assert_eq!(
            throttles.per_game.len(),
            MAX_TRACKED_GAMES,
            "`per_game` が満杯まで埋まっていない。開いた throttle を落とす分岐が踏めない"
        );
    }

    #[test]
    fn a_sustained_flood_stays_within_the_log_budget() {
        let mut throttles = RejectionThrottles::default();
        let started = Instant::now();

        let mut passed = 0u32;
        for n in 0..20_000 {
            if throttles.allow("submit_game_move", &id(&format!("flood{n}"))) {
                passed += 1;
            }
        }

        let windows = started.elapsed().as_secs_f64() / REJECTION_WARN_INTERVAL.as_secs_f64();
        let per_window = MAX_TRACKED_GAMES as f64 + 1.0;
        let budget = per_window * (windows + 1.0);
        assert!(
            f64::from(passed) <= budget,
            "1間隔の上限を超えて {passed} 行通っている（予算 {budget:.0}）"
        );
    }

    #[test]
    fn a_flood_does_not_lock_real_games_out_forever() {
        let mut throttles = quick();
        flood(&mut throttles, "submit_game_move");

        std::thread::sleep(Duration::from_millis(60));

        assert!(
            throttles.allow("submit_game_move", &id("real-a")),
            "throttle が開いても取り戻せていない"
        );
        assert!(
            throttles.allow("submit_game_move", &id("real-b")),
            "別の対局の1件目を食っている"
        );
        assert!(
            !throttles.allow("submit_game_move", &id("real-b")),
            "自分の throttle で絞れていない（まだ共有の throttle に落ちている）"
        );
    }

    #[test]
    fn a_long_id_is_never_kept_as_a_key() {
        let mut throttles = RejectionThrottles::default();
        let long = id(&"x".repeat(10_000));

        assert!(throttles.allow("submit_game_move", &long));
        assert!(
            throttles.per_game.is_empty(),
            "長い ID を鍵として持っている"
        );
        assert!(
            !throttles.allow("submit_game_move", &id(&"y".repeat(10_000))),
            "操作ごとの throttle で絞れていない"
        );
    }
}
