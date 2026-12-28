//! エンジンの機能の Tauri コマンド。イベントを `tauri` で送る方法と、拒否のログの制限を隠蔽する。

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::analysis::Request;
use super::engines::{EngineSpec, Purpose};
use super::events::{AnalysisEvent, AnalysisEventSink};
use super::game::rules::Action;
use super::game::session::GameEventSink;
use super::game::types::{GameEvent, GameId, GameSettings, GameSnapshot, Side};
use super::logging::{LogThrottle, EMIT_WARN_INTERVAL};
use super::probe::ProbeRequest;
use super::state::AppState;
use super::wire::{
    BookChoice, MateStartFailure, ProbeOutcome, SetOptionValue, StartFailure, StartOutcome,
    StartRefusal, StopOutcome,
};

const LOGT: &str = "obs_shogi::engine::commands";

pub const EVT_ANALYSIS_UPDATE: &str = "analysis-update";
pub const EVT_ANALYSIS_COMPLETE: &str = "analysis-complete";
pub const EVT_ENGINE_EXITED: &str = "engine-exited";
pub const EVT_ENGINE_UNRESPONSIVE: &str = "engine-unresponsive";
pub const EVT_ENGINE_ANSWERED: &str = "engine-answered";
pub const EVT_MATE_SEARCH_UPDATE: &str = "mate-search-update";
pub const EVT_MATE_SEARCH_FINISHED: &str = "mate-search-finished";
pub const EVT_MATE_SEARCH_ENGINE_ENDED: &str = "mate-search-engine-ended";
pub const EVT_GAME: &str = "game-event";

/// イベントを、フロントエンドに送る値
pub struct TauriEvents {
    app: AppHandle,
    warn: Mutex<LogThrottle>,
}

impl TauriEvents {
    pub fn new(app: AppHandle) -> Self {
        Self {
            app,
            warn: Mutex::new(LogThrottle::new(EMIT_WARN_INTERVAL)),
        }
    }

    fn send(&self, name: &str, payload: impl Serialize + Clone) {
        if let Err(e) = self.app.emit(name, payload) {
            if self.warn.lock().is_ok_and(|mut warn| warn.allow()) {
                log::warn!(target: LOGT, "emit failed event={name}: {e}");
            }
        }
    }
}

impl AnalysisEventSink for TauriEvents {
    fn emit(&self, event: AnalysisEvent) {
        match event {
            AnalysisEvent::Update(update) => self.send(EVT_ANALYSIS_UPDATE, update),
            AnalysisEvent::Complete(update) => self.send(EVT_ANALYSIS_COMPLETE, update),
            AnalysisEvent::EngineExited(exited) => self.send(EVT_ENGINE_EXITED, exited),
            AnalysisEvent::EngineUnresponsive(unresponsive) => {
                self.send(EVT_ENGINE_UNRESPONSIVE, unresponsive);
            }
            AnalysisEvent::EngineAnswered(answered) => self.send(EVT_ENGINE_ANSWERED, answered),
            AnalysisEvent::MateUpdate(update) => self.send(EVT_MATE_SEARCH_UPDATE, update),
            AnalysisEvent::MateFinished(finished) => self.send(EVT_MATE_SEARCH_FINISHED, finished),
            AnalysisEvent::MateEngineEnded => self.send(EVT_MATE_SEARCH_ENGINE_ENDED, ()),
        }
    }
}

impl GameEventSink for TauriEvents {
    fn emit(&self, event: GameEvent) {
        if !event.is_terminal() {
            self.send(EVT_GAME, event);
            return;
        }
        // `Over` を送れない場合は、画面が対局中のまま残るので、間隔を制限しないで記録する。
        if let Err(e) = self.app.emit(EVT_GAME, event) {
            log::error!(
                target: LOGT,
                "emit failed: {e}; the game is over on this side. \
                 the app must resync with get_game_state"
            );
        }
    }
}

/// 検討のエンジンを起動して、`readyok` を待つ。`request` は、呼び出しのたびに大きくする番号である。
///
/// 評価関数と定跡はパスで受け取る。送るオプションの名前は、エンジンが返した定義から決定する。
#[tauri::command]
pub async fn start_analysis_engine(
    state: State<'_, AppState>,
    engine_path: String,
    values: Vec<SetOptionValue>,
    eval_path: Option<String>,
    book: Option<BookChoice>,
    request: Request,
) -> Result<StartOutcome, StartFailure> {
    let spec = EngineSpec {
        path: engine_path,
        work_dir: None,
        values,
        eval_path,
        book,
        purpose: Purpose::Analysis,
    };
    state.search_turn.start_analysis_engine(spec, request).await
}

/// 検討のエンジンの使用を終了する。`request` は `start_analysis_engine` と共通の番号である。
#[tauri::command]
pub async fn shutdown_engine(state: State<'_, AppState>, request: Request) -> Result<(), String> {
    state.search_turn.shutdown_engine(request).await;
    Ok(())
}

/// `position` の検討を開始して、セッションの識別子を返す。実行中の検討と詰み探索は停止する。
#[tauri::command]
pub async fn start_analysis(
    state: State<'_, AppState>,
    position: String,
) -> Result<String, StartRefusal> {
    state.search_turn.start_analysis(&position).await
}

/// 検討を停止する。`session_id` を省略すると、実行中のセッションを停止する。
#[tauri::command]
pub async fn stop_analysis(
    state: State<'_, AppState>,
    session_id: Option<String>,
    by: Option<String>,
) -> Result<StopOutcome, String> {
    let (session_id, by) = (session_id.as_deref(), by.as_deref());
    state.search_turn.stop_analysis(session_id, by).await
}

/// 検討の探索を停止して、詰み探索を開始する。`limit_ms` を省略すると、上限の時間はない。
///
/// 戻り値は探索の識別子で、`mate-search-update` と `mate-search-finished` のイベントに含まれる。
#[tauri::command]
pub async fn start_mate_search(
    state: State<'_, AppState>,
    engine_path: String,
    values: Vec<SetOptionValue>,
    eval_path: Option<String>,
    book: Option<BookChoice>,
    position: String,
    limit_ms: Option<u64>,
) -> Result<String, MateStartFailure> {
    let spec = EngineSpec {
        path: engine_path,
        work_dir: None,
        values,
        eval_path,
        book,
        purpose: Purpose::Mate,
    };
    let limit = limit_ms.map(Duration::from_millis);
    let search_turn = &state.search_turn;
    search_turn.start_mate_search(&spec, &position, limit).await
}

/// 詰み探索を停止して、`mate-search-finished` のイベントを送ってから返る。
#[tauri::command]
pub async fn stop_mate_search(state: State<'_, AppState>) -> Result<(), String> {
    state.search_turn.stop_mate_search().await;
    Ok(())
}

/// エンジンを起動して、エンジンの情報を取得して、終了させる。
///
/// 戻り値の `reserved` は、検討の起動で、アプリが値を決定するオプションの名前である。`token` は、呼び出しの
/// たびに大きくする番号で、処理済みの番号以下の呼び出しは `cancelled` の失敗になる。
#[tauri::command]
pub async fn probe_engine(
    state: State<'_, AppState>,
    engine_path: String,
    token: ProbeRequest,
) -> Result<ProbeOutcome, StartFailure> {
    state.prober.probe(&engine_path, token).await
}

/// 対局を開始して、識別子を返す。エンジンの起動と `usinewgame` までを待つ。取り消す方法はない。
///
/// 最初の `game-event` のイベントは、このコマンドが返る前に送る。受信の登録は、呼び出す前に完了させる。
///
/// # エラー
///
/// 時間切れの説明は `TIMED_OUT` で開始する。エンジンのプロセスは残らない。
#[tauri::command]
pub async fn start_game(
    state: State<'_, AppState>,
    app: AppHandle,
    settings: GameSettings,
) -> Result<GameId, String> {
    state.games.start(TauriEvents::new(app), settings).await
}

/// 人の対局者の指し手を決定する。合法手であるかどうかは検査しない。
#[tauri::command]
pub async fn submit_game_move(
    state: State<'_, AppState>,
    game_id: GameId,
    side: Side,
    usi_move: String,
) -> Result<(), String> {
    let action = Action::SubmitMove { side, usi_move };
    let result = state.games.act(&game_id, action).await;
    log_rejection("submit_game_move", &game_id, result)
}

/// `moveDecided` のイベントに対して、対局を続行する裁定を返す。`moves` は、棋譜の開始局面からの全部の指し手である。
///
/// 指し手の数が上限を超えた場合は、終局にして `Ok` を返す。
#[tauri::command]
pub async fn continue_game(
    state: State<'_, AppState>,
    game_id: GameId,
    moves: Vec<String>,
) -> Result<(), String> {
    let result = state.games.act(&game_id, Action::Continue { moves }).await;
    log_rejection("continue_game", &game_id, result)
}

/// `moveDecided` のイベントに対して、終局の裁定を返す。`winner` を省略すると、引き分けになる。
#[tauri::command]
pub async fn end_game_by_rule(
    state: State<'_, AppState>,
    game_id: GameId,
    winner: Option<Side>,
    detail: Option<String>,
) -> Result<(), String> {
    let action = Action::EndByRule { winner, detail };
    let result = state.games.act(&game_id, action).await;
    log_rejection("end_game_by_rule", &game_id, result)
}

/// 人の対局者の投了で終局にする。
#[tauri::command]
pub async fn resign_game(
    state: State<'_, AppState>,
    game_id: GameId,
    side: Side,
) -> Result<(), String> {
    let result = state.games.act(&game_id, Action::Resign { side }).await;
    log_rejection("resign_game", &game_id, result)
}

/// 勝敗なしで終局にする。エンジンのプロセスは、`close_game` まで残る。
#[tauri::command]
pub async fn abort_game(state: State<'_, AppState>, game_id: GameId) -> Result<(), String> {
    let result = state.games.act(&game_id, Action::Abort).await;
    log_rejection("abort_game", &game_id, result)
}

/// 対局を閉じて、エンジンのプロセスを待機させるか、終了させる。終局した対局でも、呼び出す必要がある。
///
/// # エラー
///
/// `the game is busy` で開始する説明の場合だけ、もう一度呼び出すと、閉じられる場合がある。その他のエラーは
/// `Games::close` と同じである。
#[tauri::command]
pub async fn close_game(state: State<'_, AppState>, game_id: GameId) -> Result<(), String> {
    let result = state.games.close(&game_id).await;
    log_rejection("close_game", &game_id, result)
}

/// 現在の対局の状態を返す。イベントを受信できなかった場合の確認に使用する。
#[tauri::command]
pub async fn get_game_state(
    state: State<'_, AppState>,
    game_id: GameId,
) -> Result<GameSnapshot, String> {
    let result = state.games.snapshot(&game_id).await;
    log_rejection("get_game_state", &game_id, result)
}

/// 開いている対局の識別子を返す。閉じる処理の途中の対局と、終局した対局を含む。
#[tauri::command]
pub async fn list_games(state: State<'_, AppState>) -> Result<Vec<GameId>, String> {
    Ok(state.games.ids())
}

const REJECTION_WARN_INTERVAL: Duration = Duration::from_secs(1);

/// 拒否のログの間隔を別々に数える、コマンドと対局の組の数の上限
const MAX_TRACKED_GAMES: usize = 24;

static REJECTIONS: LazyLock<Mutex<Rejections>> =
    LazyLock::new(|| Mutex::new(Rejections::new(REJECTION_WARN_INTERVAL)));

/// 拒否のログを出力した時刻の記録
struct Rejections {
    interval: Duration,
    by_game: HashMap<(&'static str, GameId), LogThrottle>,
    by_command: HashMap<&'static str, LogThrottle>,
}

impl Rejections {
    fn new(interval: Duration) -> Self {
        Self {
            interval,
            by_game: HashMap::new(),
            by_command: HashMap::new(),
        }
    }

    /// ログを出力してよいかどうかを返す。対局の数が上限に達している場合と、識別子が長い場合は、コマンドごとに
    /// 数える。
    fn allow(&mut self, command: &'static str, game_id: &GameId) -> bool {
        let new = || LogThrottle::new(self.interval);
        if game_id.is_safe_to_retain() {
            let key = (command, game_id.clone());
            if !self.by_game.contains_key(&key) && self.by_game.len() >= MAX_TRACKED_GAMES {
                self.by_game.retain(|_, throttle| !throttle.is_open());
            }
            if self.by_game.contains_key(&key) || self.by_game.len() < MAX_TRACKED_GAMES {
                return self.by_game.entry(key).or_insert_with(new).allow();
            }
        }
        self.by_command.entry(command).or_insert_with(new).allow()
    }
}

fn log_rejection<T>(
    command: &'static str,
    game_id: &GameId,
    result: Result<T, String>,
) -> Result<T, String> {
    if let Err(error) = &result {
        let is_allowed = REJECTIONS
            .lock()
            .is_ok_and(|mut rejections| rejections.allow(command, game_id));
        if is_allowed {
            log::warn!(target: LOGT, "{}", rejection_line(command, game_id, error));
        }
    }
    result
}

fn rejection_line(command: &str, game_id: &GameId, error: &str) -> String {
    format!("{command} rejected game={game_id}: {error}")
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use super::*;
    use crate::engine::game::types::longest_id_in_text;
    use crate::engine::logging::LOG_FILE_BUDGET;

    fn id(value: &str) -> GameId {
        GameId::new(value.to_string())
    }

    fn fill(rejections: &mut Rejections) {
        for n in 0..MAX_TRACKED_GAMES {
            rejections.allow("submit_game_move", &id(&format!("other-{n}")));
        }
        assert_eq!(rejections.by_game.len(), MAX_TRACKED_GAMES);
    }

    #[test]
    fn each_game_and_command_has_its_own_interval() {
        let mut rejections = Rejections::new(REJECTION_WARN_INTERVAL);
        assert!(rejections.allow("continue_game", &id("a")));
        assert!(!rejections.allow("continue_game", &id("a")));
        assert!(rejections.allow("continue_game", &id("b")));
        assert!(rejections.allow("close_game", &id("a")));
    }

    #[test]
    fn many_games_share_one_line_per_interval() {
        let mut rejections = Rejections::new(REJECTION_WARN_INTERVAL);
        let started = Instant::now();
        let logged = (0..20_000)
            .filter(|n| rejections.allow("submit_game_move", &id(&format!("game-{n}"))))
            .count();
        let intervals = started.elapsed().as_secs_f64() / REJECTION_WARN_INTERVAL.as_secs_f64();
        let limit = (MAX_TRACKED_GAMES + 1) as f64 * (intervals + 1.0);
        assert!(logged as f64 <= limit, "{logged}");
    }

    #[test]
    fn a_game_gets_its_own_interval_after_the_others_pass() {
        let interval = Duration::from_millis(20);
        let mut rejections = Rejections::new(interval);
        fill(&mut rejections);
        std::thread::sleep(interval * 3);
        assert!(rejections.allow("submit_game_move", &id("a")));
        assert!(rejections.allow("submit_game_move", &id("b")));
        assert!(!rejections.allow("submit_game_move", &id("b")));
    }

    #[test]
    fn a_long_id_is_not_retained() {
        let mut rejections = Rejections::new(REJECTION_WARN_INTERVAL);
        assert!(rejections.allow("submit_game_move", &id(&"x".repeat(10_000))));
        assert!(!rejections.allow("submit_game_move", &id(&"y".repeat(10_000))));
        assert!(rejections.by_game.is_empty());
    }

    #[test]
    fn the_log_file_keeps_thirty_seconds_of_rejections() {
        let commands: Vec<&str> = include_str!("commands.rs")
            .lines()
            .filter_map(|line| line.trim_start().strip_prefix("log_rejection(\""))
            .filter_map(|rest| rest.split('"').next())
            .collect();
        let longest = commands.iter().max_by_key(|name| name.len());
        let longest = longest.expect("拒否を記録するコマンドがない");
        let game_id = longest_id_in_text();
        let error = format!("the game is busy and could not be closed: {game_id}");
        let line = rejection_line(longest, &game_id, &error);
        let per_interval = (MAX_TRACKED_GAMES + commands.len()) * line.len();
        let intervals = 30_000 / REJECTION_WARN_INTERVAL.as_millis();
        assert!(
            per_interval as u128 * intervals <= LOG_FILE_BUDGET,
            "{per_interval}"
        );
    }
}
