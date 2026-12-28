//! 開いている対局の一覧と、対局の進行。エンジンの準備、`rules` が返した処理の実行、対局を閉じる処理と他の操作の
//! 競合を隠蔽する。

use std::collections::{BTreeSet, HashMap};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use oxshogi_usi::{BestMove, GoParams};
use tokio::sync::{mpsc, oneshot};
use tokio::time::MissedTickBehavior;
use tokio_util::sync::CancellationToken;

use crate::engine::engines::{EngineSpec, Engines, Purpose, ReadyEngine};
use crate::engine::error::EngineError;
use crate::engine::logging::{shown, LogThrottle, MAX_SUMMARY_LEN};
use crate::engine::process::{end_each, Ending, Killer};
use crate::engine::search::{self, Progress, SearchEnd, SearchHandle, StopRule};
use crate::engine::wire::AnalysisResult;

use super::rules::{Action, Effect, Game, Now, SearchOutcome, ALREADY_OVER, MAX_DETAIL_LEN};
use super::types::{GameEvent, GameId, GameResult, GameSettings, GameSnapshot, PlayerSpec, Side};

const LOGT: &str = "obs_shogi::engine::game";

/// 対局の全部のエンジンの、起動から `usinewgame` までの上限。上限に達した時点で実行中の書き込みと、失敗した場合の
/// プロセスの終了の時間は含まない
pub const START_TIMEOUT: Duration = Duration::from_secs(90);

/// 対局を閉じる処理で、全部の探索の停止を待つ上限
pub const CLOSE_IDLE_TIMEOUT: Duration = Duration::from_secs(10);

/// 対局を閉じる処理で、対局の中断を待つ上限
pub const CLOSE_ABORT_TIMEOUT: Duration = Duration::from_secs(8);

/// `stop` を送ってから、`bestmove` を待つ上限
const STOP_GRACE: Duration = Duration::from_secs(5);

/// 時間切れと、エンジンが応答しないことを判定する間隔
const TICK: Duration = Duration::from_millis(100);

const CLOCK_WARN_INTERVAL: Duration = Duration::from_secs(5);

/// 対局のイベントを受信する値
pub trait GameEventSink: Send + Sync + 'static {
    /// 1つのイベントを受信する。対局の処理の中で、同期で呼び出されるので、実装は待たないで返る。失敗は、
    /// 呼び出し側に返さない。
    fn emit(&self, event: GameEvent);
}

/// 開いている対局の一覧。対局は、終局した後も、`close` を呼び出すまで残る
///
/// 対局の識別子を受け取るメソッドは、対局がない場合に `unknown game`、閉じる処理の途中の場合に `the game is
/// being closed` で開始するエラーを返す。
#[derive(Debug, Clone)]
pub struct Games {
    engines: Engines,
    list: Arc<Mutex<List>>,
}

#[derive(Debug, Default)]
struct List {
    open: HashMap<GameId, Arc<Session>>,
    closing: BTreeSet<GameId>,
}

impl Games {
    pub fn new(engines: Engines) -> Self {
        Self {
            engines,
            list: Arc::default(),
        }
    }

    /// 対局を開始して、識別子を返す。エンジンの起動と `usinewgame` までを待つ。待ち時間の上限は `START_TIMEOUT` で、
    /// 取り消す方法はない。
    ///
    /// 最初の `GameEvent::TurnChanged` は、返る前に `events` に送る。最初の探索の失敗は、`GameEvent::Over` で送る。
    ///
    /// # エラー
    ///
    /// 設定の検査の失敗と、エンジンの起動の失敗を返す。時間切れの説明は `TIMED_OUT` で開始する。両方のエンジンの
    /// 起動が失敗した場合は、先手の失敗を返す。エンジンのプロセスは残らない。
    pub async fn start(
        &self,
        events: impl GameEventSink,
        settings: GameSettings,
    ) -> Result<GameId, String> {
        settings.validate()?;
        let deadline = Instant::now() + START_TIMEOUT;
        let engines = match tokio::join!(
            self.ready_player(&settings.black, deadline),
            self.ready_player(&settings.white, deadline),
        ) {
            (Ok(black), Ok(white)) => [black, white],
            (Err(error), other) | (other, Err(error)) => {
                if let Ok(Some(engine)) = other {
                    engine.end(Ending::Quit).await;
                }
                return Err(error);
            }
        };
        let id = GameId::new(uuid::Uuid::new_v4().to_string());
        let session = Session::start(id.clone(), events, settings, engines).await;
        self.list().open.insert(id.clone(), Arc::new(session));
        log::info!(target: LOGT, "start: ok game_id={id}");
        Ok(id)
    }

    /// 対局者のエンジンを準備する。人の対局者の場合は `None` を返す。
    async fn ready_player(
        &self,
        player: &PlayerSpec,
        deadline: Instant,
    ) -> Result<Option<ReadyEngine>, String> {
        let Some(spec) = engine_spec(player) else {
            return Ok(None);
        };
        let never = CancellationToken::new();
        let name = shown(player.name(), MAX_SUMMARY_LEN);
        match self
            .engines
            .ready(&spec, None, Some(deadline), &never)
            .await
        {
            Ok(engine) => Ok(Some(engine)),
            Err(error) => Err(start_failure(&name, &error)),
        }
    }

    /// 対局の操作を実行する。
    ///
    /// # エラー
    ///
    /// 対局がない場合と、`Game::act` が操作を拒否した場合に返す。
    pub async fn act(&self, game_id: &GameId, action: Action) -> Result<(), String> {
        self.session(game_id)?.act(action).await
    }

    /// 現在の対局の状態を返す。終局した対局でも返す。
    ///
    /// # エラー
    ///
    /// 対局がない場合に返す。
    pub async fn snapshot(&self, game_id: &GameId) -> Result<GameSnapshot, String> {
        self.session(game_id)?.snapshot().await
    }

    /// 開いている対局の識別子を返す。閉じる処理の途中の対局と、終局した対局を含む。
    pub fn ids(&self) -> Vec<GameId> {
        let list = self.list();
        let ids: BTreeSet<GameId> = list.open.keys().chain(&list.closing).cloned().collect();
        ids.into_iter().collect()
    }

    /// 対局を閉じる。終局していない場合は、中断する。全部の探索の停止を確認できた場合は、エンジンのプロセスを待機させて、
    /// 確認できない場合は終了させる。
    ///
    /// # エラー
    ///
    /// 他の操作の実行中の場合は、`the game is busy and could not be closed` で開始する説明を返す。対局の中断だけを
    /// 試みて、対局とエンジンのプロセスは残る。もう一度呼び出すと、閉じられる場合がある。
    pub async fn close(&self, game_id: &GameId) -> Result<(), String> {
        let session = {
            let mut list = self.list();
            let session = list.take(game_id)?;
            list.closing.insert(game_id.clone());
            session
        };
        let closing = Closing {
            games: self,
            game_id,
        };
        match Arc::try_unwrap(session) {
            Ok(session) => {
                session.close(&self.engines).await;
                drop(closing);
                Ok(())
            }
            Err(session) => {
                session.abort_in_time().await;
                self.list().open.insert(game_id.clone(), session);
                drop(closing);
                Err(format!(
                    "the game is busy and could not be closed: {game_id}"
                ))
            }
        }
    }

    /// 全部の対局を、1つずつ閉じる。閉じられなかった対局の識別子を返す。
    pub async fn close_all(&self) -> Vec<GameId> {
        let ids: Vec<GameId> = self.list().open.keys().cloned().collect();
        let mut left = Vec::new();
        for id in ids {
            if let Err(e) = self.close(&id).await {
                log::warn!(target: LOGT, "close_all: could not close {id}: {e}");
                left.push(id);
            }
        }
        left
    }

    fn session(&self, game_id: &GameId) -> Result<Arc<Session>, String> {
        self.list().find(game_id).cloned()
    }

    fn list(&self) -> MutexGuard<'_, List> {
        self.list.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl List {
    fn find(&self, game_id: &GameId) -> Result<&Arc<Session>, String> {
        if self.closing.contains(game_id) {
            return Err(format!("the game is being closed: {game_id}"));
        }
        self.open
            .get(game_id)
            .ok_or_else(|| format!("unknown game: {game_id}"))
    }

    fn take(&mut self, game_id: &GameId) -> Result<Arc<Session>, String> {
        self.find(game_id)?;
        self.open
            .remove(game_id)
            .ok_or_else(|| format!("unknown game: {game_id}"))
    }
}

/// 対局を閉じる処理の途中であることの記録。ドロップすると、記録を削除する
struct Closing<'a> {
    games: &'a Games,
    game_id: &'a GameId,
}

impl Drop for Closing<'_> {
    fn drop(&mut self) {
        self.games.list().closing.remove(self.game_id);
    }
}

fn engine_spec(player: &PlayerSpec) -> Option<EngineSpec> {
    match player {
        PlayerSpec::Human { .. } => None,
        PlayerSpec::Engine {
            engine_path,
            work_dir,
            options,
            eval_path,
            book,
            ponder,
            ..
        } => Some(EngineSpec {
            path: engine_path.clone(),
            work_dir: work_dir.clone(),
            values: options.clone(),
            eval_path: eval_path.clone(),
            book: book.clone(),
            purpose: Purpose::Game { ponder: *ponder },
        }),
    }
}

// 画面は、時間切れを文の先頭で判定する。対局者の名前が `TIMED_OUT` でも、時間切れに分類させない。
fn start_failure(name: &str, error: &EngineError) -> String {
    let text = error.to_text();
    if matches!(error, EngineError::Timeout(_)) {
        format!("{text} (while starting {name})")
    } else {
        format!("failed to start {name}: {text}")
    }
}

/// 1つの対局のタスクとの通信。ドロップすると、対局のタスクが探索を停止して終了する
#[derive(Debug)]
struct Session {
    game_id: GameId,
    requests: mpsc::UnboundedSender<Request>,
    killers: Vec<Killer>,
}

#[derive(Debug)]
enum Request {
    Act(Action, oneshot::Sender<Result<(), String>>),
    Snapshot(oneshot::Sender<GameSnapshot>),
    /// 全部の探索が終了した後に、エンジンを渡して、対局のタスクを終了する
    Release(oneshot::Sender<Vec<ReadyEngine>>),
}

impl Session {
    async fn start(
        game_id: GameId,
        events: impl GameEventSink,
        settings: GameSettings,
        engines: [Option<ReadyEngine>; 2],
    ) -> Self {
        let killers = engines.iter().flatten().map(ReadyEngine::killer).collect();
        let (requests, received) = mpsc::unbounded_channel();
        let (sender, from_searches) = mpsc::unbounded_channel();
        let mut clock = WallClock::default();
        let mut table = Table {
            game: Game::start(game_id.clone(), settings, clock.now()),
            game_id: game_id.clone(),
            clock,
            events: Box::new(events),
            seats: engines.map(|engine| Seat {
                engine,
                search: None,
            }),
            searches: sender,
        };
        table.run_effects().await;
        tokio::spawn(table.run(received, from_searches));
        Self {
            game_id,
            requests,
            killers,
        }
    }

    async fn act(&self, action: Action) -> Result<(), String> {
        self.ask(|reply| Request::Act(action, reply)).await?
    }

    async fn snapshot(&self) -> Result<GameSnapshot, String> {
        self.ask(Request::Snapshot).await
    }

    async fn ask<T>(
        &self,
        request: impl FnOnce(oneshot::Sender<T>) -> Request,
    ) -> Result<T, String> {
        let ended = || "game session has ended".to_string();
        let (reply, replied) = oneshot::channel();
        self.requests.send(request(reply)).map_err(|_| ended())?;
        replied.await.map_err(|_| ended())
    }

    /// 対局の中断を、`CLOSE_ABORT_TIMEOUT` まで待つ。中断できない場合は、ログだけに記録する。
    async fn abort_in_time(&self) {
        let game_id = &self.game_id;
        match tokio::time::timeout(CLOSE_ABORT_TIMEOUT, self.act(Action::Abort)).await {
            Ok(Ok(())) => {}
            Ok(Err(e)) if e == ALREADY_OVER => {}
            Ok(Err(e)) => log::error!(target: LOGT, "close: could not abort {game_id}: {e}"),
            Err(_) => log::warn!(target: LOGT, "close: abort timed out {game_id}"),
        }
    }

    async fn close(self, engines: &Engines) {
        self.abort_in_time().await;
        let released = self.ask(Request::Release);
        match tokio::time::timeout(CLOSE_IDLE_TIMEOUT, released).await {
            Ok(Ok(released)) => {
                for engine in released {
                    engines.put_idle(engine).await;
                }
            }
            Ok(Err(_)) | Err(_) => {
                let game_id = &self.game_id;
                log::warn!(target: LOGT, "close: the searches did not end {game_id}");
                end_each(self.killers, Ending::Quit).await;
            }
        }
    }
}

/// 1つの対局のタスクの状態
struct Table {
    game_id: GameId,
    game: Game,
    clock: WallClock,
    events: Box<dyn GameEventSink>,
    /// `Side::index` の順である
    seats: [Seat; 2],
    searches: mpsc::UnboundedSender<(Side, FromSearch)>,
}

/// 1つの対局者のエンジン。人の対局者では、両方が常に `None` である
struct Seat {
    /// 探索の間は、探索のタスクが所有するので `None` になる
    engine: Option<ReadyEngine>,
    search: Option<SearchHandle>,
}

/// 探索のタスクが送る値
enum FromSearch {
    Info(AnalysisResult),
    /// 1回の探索で、最後に1つだけ送る
    Ended(Box<ReadyEngine>, SearchOutcome),
}

impl Table {
    async fn run(
        mut self,
        mut requests: mpsc::UnboundedReceiver<Request>,
        mut from_searches: mpsc::UnboundedReceiver<(Side, FromSearch)>,
    ) {
        let mut ticks = tokio::time::interval(TICK);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        let mut release = None;
        loop {
            tokio::select! {
                request = requests.recv() => match request {
                    Some(Request::Act(action, reply)) => {
                        let result = self.game.act(action, self.clock.now());
                        self.run_effects().await;
                        let _ = reply.send(result);
                    }
                    Some(Request::Snapshot(reply)) => {
                        let _ = reply.send(self.game.snapshot(self.clock.now()));
                    }
                    Some(Request::Release(reply)) => release = Some(reply),
                    None => break,
                },
                Some((side, message)) = from_searches.recv() => {
                    self.receive(side, message);
                    self.run_effects().await;
                }
                _ = ticks.tick(), if !self.game.is_over() => {
                    self.game.tick(self.clock.now());
                    self.run_effects().await;
                }
            }
            let is_searching = self.seats.iter().any(|seat| seat.search.is_some());
            if let Some(reply) = release.take_if(|_| !is_searching) {
                let engines = self.seats.into_iter().filter_map(|seat| seat.engine);
                let _ = reply.send(engines.collect());
                return;
            }
        }
        for seat in self.seats {
            if let Some(search) = seat.search {
                search.stop();
            }
        }
    }

    fn receive(&mut self, side: Side, message: FromSearch) {
        let now = self.clock.now();
        match message {
            FromSearch::Info(result) => self.game.search_info(side, result, now),
            FromSearch::Ended(engine, outcome) => {
                if let SearchOutcome::Failed(why) = &outcome {
                    let why = shown(why, MAX_DETAIL_LEN);
                    log::error!(target: LOGT, "engine failed side={side:?}: {why}");
                }
                self.seats[side.index()] = Seat {
                    engine: Some(*engine),
                    search: None,
                };
                self.game.search_ended(side, outcome, now);
            }
        }
    }

    async fn run_effects(&mut self) {
        while let Some(effect) = self.game.next_effect() {
            match effect {
                Effect::Emit(event) => {
                    if let GameEvent::Over { result, .. } = &event {
                        log::info!(target: LOGT, "{}", over_line(&self.game_id, result));
                    }
                    self.events.emit(event);
                }
                Effect::Search { side, position, go } => self.search(side, position, go),
                Effect::Stop(side) => {
                    if let Some(search) = &self.seats[side.index()].search {
                        search.stop();
                    }
                }
                Effect::Ponderhit(side) => {
                    let sent = match &self.seats[side.index()].search {
                        Some(search) => search.ponderhit().await,
                        None => Ok(()),
                    };
                    if let Err(e) = &sent {
                        log::warn!(target: LOGT, "ponderhit failed side={side:?}: {e}");
                    }
                    self.game
                        .ponderhit_sent(side, sent.is_ok(), self.clock.now());
                }
                Effect::GameOver { side, result } => {
                    if let Some(engine) = &self.seats[side.index()].engine {
                        if let Err(e) = engine.usi().game_over(result).await {
                            log::warn!(target: LOGT, "gameover failed side={side:?}: {e}");
                        }
                    }
                }
            }
        }
    }

    fn search(&mut self, side: Side, position: String, go: GoParams) {
        let seat = &mut self.seats[side.index()];
        let Some(engine) = seat.engine.take() else {
            log::error!(target: LOGT, "search: the engine is not idle side={side:?}");
            return;
        };
        let (handle, requests) = SearchHandle::new();
        seat.search = Some(handle);
        let sender = self.searches.clone();
        // 送れない場合は、対局のタスクが終了している。エンジンはドロップして、強制終了する。
        let report = move |message| {
            let _ = sender.send((side, message));
        };
        tokio::spawn(async move {
            let running = match search::start(engine, &position, go, requests).await {
                Ok(running) => running,
                Err(refused) => {
                    let why = format!("failed to start the search: {}", refused.error);
                    let engine = Box::new(refused.engine);
                    report(FromSearch::Ended(engine, SearchOutcome::Failed(why)));
                    return;
                }
            };
            let rule = StopRule {
                grace: STOP_GRACE,
                limit: None,
            };
            let on_progress = |progress: Progress| {
                if let Progress::Result(result) = progress {
                    report(FromSearch::Info(result.clone()));
                }
            };
            let finished = running.finish(rule, on_progress).await;
            if finished.has_unsent && matches!(finished.end, SearchEnd::BestMove(_)) {
                report(FromSearch::Info(finished.result));
            }
            let engine = Box::new(finished.engine);
            report(FromSearch::Ended(engine, outcome(finished.end)));
        });
    }
}

fn outcome(end: SearchEnd) -> SearchOutcome {
    match end {
        SearchEnd::BestMove(BestMove::Move { best, ponder }) => {
            SearchOutcome::Move { usi: best, ponder }
        }
        SearchEnd::BestMove(BestMove::Resign) => SearchOutcome::Resign,
        SearchEnd::BestMove(BestMove::Win) => SearchOutcome::DeclareWin,
        SearchEnd::Stopped { .. } => SearchOutcome::Stopped,
        // `stop` の書き込みが上限の時間を超えた場合は、エンジンが `stop` を受信したかどうかが分からない。
        SearchEnd::Unanswered(_) | SearchEnd::StopFailed(EngineError::Timeout(_)) => {
            SearchOutcome::StopUnanswered
        }
        SearchEnd::StopFailed(e) => {
            SearchOutcome::Failed(format!("could not stop the search: {e}"))
        }
        SearchEnd::Checkmate(_) | SearchEnd::EngineEnded => {
            SearchOutcome::Failed("engine stopped responding".to_string())
        }
    }
}

struct WallClock {
    warn: LogThrottle,
}

impl Default for WallClock {
    fn default() -> Self {
        Self {
            warn: LogThrottle::new(CLOCK_WARN_INTERVAL),
        }
    }
}

impl WallClock {
    fn now(&mut self) -> Now {
        let since_epoch = SystemTime::now().duration_since(UNIX_EPOCH).ok();
        if since_epoch.is_none() && self.warn.allow() {
            log::warn!(target: LOGT, "clocks: wall clock is before the epoch");
        }
        Now {
            at: Instant::now(),
            epoch_ms: since_epoch.and_then(|since| u64::try_from(since.as_millis()).ok()),
        }
    }
}

fn over_line(game_id: &GameId, result: &GameResult) -> String {
    let detail = result.detail.as_deref();
    let detail = detail.map_or("-".to_string(), |detail| shown(detail, MAX_DETAIL_LEN));
    format!(
        "over game_id={game_id} reason={:?} winner={:?} detail={detail}",
        result.reason, result.winner
    )
}

#[cfg(test)]
mod limits {
    use super::*;
    use crate::engine::error::TIMED_OUT;
    use crate::engine::game::clock::{HARD_TURN_LIMIT, SETTLE_LIMIT, SILENCE_LIMIT};
    use crate::engine::game::types::{longest_id_in_text, GameOverReason};
    use crate::engine::logging::MAX_LINE_BYTES;
    use crate::engine::usi::{PREVIOUS_SEARCH_LIMIT, WRITE_TIMEOUT};

    #[test]
    fn each_limit_is_longer_than_what_it_waits_for() {
        let stopping = WRITE_TIMEOUT + STOP_GRACE;
        assert!(SETTLE_LIMIT > stopping);
        assert!(CLOSE_IDLE_TIMEOUT > stopping);
        // 中断の処理は、2つのエンジンへの `gameover` と、実行中の `ponderhit` の書き込みを待つ。
        assert!(CLOSE_ABORT_TIMEOUT > WRITE_TIMEOUT * 3);
        assert!(PREVIOUS_SEARCH_LIMIT >= STOP_GRACE * 2);
        assert!(SILENCE_LIMIT > SETTLE_LIMIT);
        assert!(HARD_TURN_LIMIT > SILENCE_LIMIT);
    }

    #[test]
    fn the_result_is_one_bounded_line() {
        let mut result = GameResult {
            winner: Some(Side::White),
            reason: GameOverReason::EngineFailure,
            detail: Some("\u{10ffff}".repeat(50_000)),
        };
        let line = over_line(&longest_id_in_text(), &result);
        assert!(line.len() <= MAX_LINE_BYTES, "{}", line.len());
        result.detail = None;
        let line = over_line(&GameId::new("g".to_string()), &result);
        assert_eq!(
            line,
            "over game_id=g reason=EngineFailure winner=Some(White) detail=-"
        );
    }

    #[test]
    fn a_stop_that_fails_is_not_the_same_as_no_answer() {
        let timeout = EngineError::Timeout("timed out writing".to_string());
        let written = outcome(SearchEnd::StopFailed(timeout));
        assert_eq!(written, SearchOutcome::StopUnanswered);
        let ended = outcome(SearchEnd::StopFailed(EngineError::communication("ended")));
        let why = "could not stop the search: Communication failed: ended".to_string();
        assert_eq!(ended, SearchOutcome::Failed(why));
    }

    #[test]
    fn only_a_timeout_starts_with_the_marker() {
        let late = EngineError::Timeout(format!("{TIMED_OUT} before the engine said usiok"));
        assert_eq!(
            start_failure("先手", &late),
            "timed out before the engine said usiok (while starting 先手)"
        );
        let failed = start_failure(TIMED_OUT, &EngineError::startup("os error 13"));
        assert_eq!(
            failed,
            "failed to start timed out: Engine startup failed: os error 13"
        );
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::engines::script::{until, ScriptEngine, DECLARES};
    use crate::engine::game::types::sample::{engine, game, human, time, HIRATE};
    use crate::engine::game::types::{GameOverReason, GamePhaseView};
    use Side::White;

    #[derive(Clone, Default)]
    struct Record(Arc<Mutex<Vec<GameEvent>>>);

    impl GameEventSink for Record {
        fn emit(&self, event: GameEvent) {
            self.0.lock().expect("記録").push(event);
        }
    }

    impl Record {
        fn all<T>(&self, pick: impl Fn(&GameEvent) -> Option<T>) -> Vec<T> {
            self.0
                .lock()
                .expect("記録")
                .iter()
                .filter_map(pick)
                .collect()
        }

        fn names(&self) -> Vec<&'static str> {
            self.all(|event| {
                Some(match event {
                    GameEvent::TurnChanged { .. } => "turn",
                    GameEvent::SearchInfo { .. } => "info",
                    GameEvent::MoveDecided { .. } => "move",
                    GameEvent::ClockUpdated { .. } => return None,
                    GameEvent::Over { .. } => "over",
                })
            })
        }

        fn moves(&self) -> Vec<String> {
            self.all(|event| match event {
                GameEvent::MoveDecided { usi_move, .. } => Some(usi_move.clone()),
                _ => None,
            })
        }

        fn over(&self) -> Option<GameResult> {
            let mut over = self.all(|event| match event {
                GameEvent::Over { result, .. } => Some(result.clone()),
                _ => None,
            });
            assert!(over.len() <= 1, "終局を2回以上発行した");
            over.pop()
        }
    }

    struct Bench {
        script: ScriptEngine,
        games: Games,
        record: Record,
    }

    impl std::ops::Deref for Bench {
        type Target = ScriptEngine;

        fn deref(&self) -> &ScriptEngine {
            &self.script
        }
    }

    impl Bench {
        async fn new(tag: &str, cases: &str) -> Self {
            let script = ScriptEngine::new(tag, cases).await;
            Self {
                games: Games::new(script.engines.clone()),
                script,
                record: Record::default(),
            }
        }

        async fn start(&self, settings: GameSettings) -> GameId {
            let started = self.games.start(self.record.clone(), settings).await;
            started.expect("開始できない")
        }

        /// 先手がこのエンジン、後手が人の対局を開始する。
        async fn start_black(&self, ponder: bool) -> GameId {
            self.start(game(engine(&self.path, ponder), human())).await
        }

        async fn play(&self, id: &GameId, usi_move: &str) {
            let action = Action::SubmitMove {
                side: White,
                usi_move: usi_move.to_string(),
            };
            self.games.act(id, action).await.expect("指し手");
        }

        async fn rule(&self, id: &GameId, moves: &str) {
            let moves = moves.split_whitespace().map(str::to_string).collect();
            let ruled = self.games.act(id, Action::Continue { moves }).await;
            ruled.expect("裁定");
        }

        async fn decided(&self, count: usize) {
            until("指し手", || self.record.moves().len() == count).await;
        }

        async fn over(&self) -> GameResult {
            until("終局", || self.record.over().is_some()).await;
            self.record.over().expect("終局")
        }

        /// `usinewgame` より後に送った行を返す。
        fn sent_in_game(&self) -> Vec<String> {
            let sent = self.sent();
            let at = sent.iter().rposition(|line| line == "usinewgame");
            sent[at.map_or(0, |at| at + 1)..].to_vec()
        }
    }

    fn named(name: &str, path: &str) -> PlayerSpec {
        let mut player = engine(path, false);
        if let PlayerSpec::Engine { name: current, .. } = &mut player {
            *current = name.to_string();
        }
        player
    }

    const GO: &str = "go btime 600000 wtime 600000";
    const MOVES: &str = "go*) echo 'info depth 1 pv 7g7f'; echo 'info depth 2 pv 7g7f'; \
                         echo 'bestmove 7g7f ponder 3c3d';;";

    #[tokio::test]
    async fn an_info_is_sent_once_and_checkmate_is_ignored() {
        let cases =
            "go*) echo 'info depth 1 pv 7g7f'; echo 'checkmate nomate'; echo 'bestmove 7g7f';;";
        let bench = Bench::new("game-checkmate", cases).await;
        bench.start_black(false).await;
        bench.decided(1).await;
        assert_eq!(bench.record.names(), ["turn", "info", "move"]);
    }

    #[tokio::test]
    async fn an_engine_moves_and_waits_for_the_ruling() {
        let bench = Bench::new("game-move", MOVES).await;
        let id = bench.start_black(false).await;
        assert_eq!(bench.record.names().first(), Some(&"turn"));
        bench.decided(1).await;
        // 間隔のために保持していた `info` も、指し手より先に発行する。
        assert_eq!(bench.record.names(), ["turn", "info", "info", "move"]);
        let snapshot = bench.games.snapshot(&id).await.expect("状態");
        assert_eq!(snapshot.game_id, id);
        assert!(matches!(
            snapshot.phase,
            GamePhaseView::AwaitingRuling { .. }
        ));
        assert_eq!(
            bench.sent_in_game(),
            [format!("position sfen {HIRATE}"), GO.to_string()]
        );

        bench.rule(&id, "7g7f").await;
        bench.play(&id, "3c3d").await;
        bench.rule(&id, "7g7f 3c3d").await;
        bench.decided(3).await;
        let sent = bench.sent_in_game();
        assert_eq!(sent[2], format!("position sfen {HIRATE} moves 7g7f 3c3d"));
        assert!(sent[3].starts_with("go btime "), "{sent:?}");
        assert_eq!(sent.len(), 4);
    }

    #[tokio::test]
    async fn the_next_game_uses_the_engine_of_the_closed_game() {
        let cases = format!("{DECLARES}\n{MOVES}");
        let bench = Bench::new("game-again", &cases).await;
        for games in 1..=2 {
            let id = bench.start_black(false).await;
            bench.decided(games).await;
            bench.games.close(&id).await.expect("閉じる");
            assert_eq!(bench.processes.count(), 1);
            let unknown = bench.games.snapshot(&id).await.expect_err("残っている");
            assert_eq!(unknown, format!("unknown game: {id}"));
            until("gameover", || bench.count("gameover draw") == games).await;
        }
        assert_eq!(bench.starts(), 1);
        assert_eq!((bench.count("isready"), bench.count("usinewgame")), (2, 2));
        assert!(bench.count("setoption name MultiPV value 1") >= 1);
        assert!(bench.games.ids().is_empty());
    }

    #[tokio::test]
    async fn an_expected_move_sends_ponderhit() {
        let cases = "'go ponder'*) ;;\nponderhit) echo 'info depth 9 pv 2g2f'; \
                     echo 'bestmove 2g2f';;\ngo*) echo 'bestmove 7g7f ponder 3c3d';;";
        let bench = Bench::new("game-ponderhit", cases).await;
        let id = bench.start_black(true).await;
        bench.decided(1).await;
        bench.rule(&id, "7g7f").await;
        bench.play(&id, "3c3d").await;
        bench.rule(&id, "7g7f 3c3d").await;
        bench.decided(3).await;
        assert_eq!(bench.record.moves(), ["7g7f", "3c3d", "2g2f"]);
        let sent = bench.sent_in_game();
        assert_eq!(sent[2], format!("position sfen {HIRATE} moves 7g7f 3c3d"));
        assert!(sent[3].starts_with("go ponder btime "), "{sent:?}");
        assert_eq!(sent[4..], ["ponderhit"]);
    }

    #[tokio::test]
    async fn an_unexpected_move_stops_the_pondering_first() {
        let cases = "'go ponder'*) ;;\nstop) sleep 0.2; echo 'bestmove 9i9h'; answered=1;;\n\
                     go*) if [ -n \"$answered\" ]; then echo 'bestmove 2g2f'; \
                     else echo 'bestmove 7g7f ponder 3c3d'; fi;;";
        let bench = Bench::new("game-ponder-miss", cases).await;
        let id = bench.start_black(true).await;
        bench.decided(1).await;
        bench.rule(&id, "7g7f").await;
        bench.play(&id, "8c8d").await;
        bench.rule(&id, "7g7f 8c8d").await;
        bench.decided(3).await;
        assert_eq!(bench.record.moves(), ["7g7f", "8c8d", "2g2f"]);
        let sent = bench.sent_in_game();
        assert_eq!(sent[4], "stop");
        assert_eq!(sent[5], format!("position sfen {HIRATE} moves 7g7f 8c8d"));
        assert!(sent[6].starts_with("go btime "), "{sent:?}");
        assert_eq!(sent.len(), 7);
    }

    #[tokio::test]
    async fn closing_during_a_search_waits_for_the_answer_to_stop() {
        let bench = Bench::new("game-close", "stop) sleep 0.3; echo 'bestmove 7g7f';;").await;
        let id = bench.start_black(false).await;
        until("go", || bench.count(GO) == 1).await;
        let (closed, ()) = tokio::join!(bench.games.close(&id), async {
            until("stop", || bench.count("stop") == 1).await;
            let refused = bench
                .games
                .snapshot(&id)
                .await
                .expect_err("閉じる処理の途中");
            assert_eq!(refused, format!("the game is being closed: {id}"));
            assert_eq!(bench.games.close(&id).await, Err(refused));
            assert_eq!(bench.games.ids(), std::slice::from_ref(&id));
        });
        assert_eq!(closed, Ok(()));
        assert_eq!(bench.over().await.reason, GameOverReason::Aborted);
        until("gameover", || bench.sent_in_game().len() == 4).await;
        assert_eq!(bench.sent_in_game()[2..], ["stop", "gameover draw"]);
        assert_eq!(bench.processes.count(), 1);
        assert!(bench.games.ids().is_empty());
        let gone = bench.games.close(&id).await;
        assert_eq!(gone, Err(format!("unknown game: {id}")));
    }

    #[tokio::test]
    async fn only_the_engine_that_ignores_stop_is_ended() {
        let silent = Bench::new("game-silent", "stop) ;;").await;
        let other = ScriptEngine::new("game-silent-other", "").await;
        let players = game(engine(&silent.path, false), engine(&other.path, false));
        let id = silent.start(players).await;
        until("go", || silent.count(GO) == 1).await;
        silent.games.act(&id, Action::Abort).await.expect("中断");
        silent.games.close(&id).await.expect("閉じる");
        assert_eq!(silent.count("stop"), 1);
        until("gameover", || other.count("gameover draw") == 1).await;
        assert_eq!(silent.count("gameover draw"), 0);
        assert_eq!((silent.processes.count(), other.count("quit")), (1, 0));
    }

    #[tokio::test]
    async fn an_engine_that_ends_loses() {
        let searching = Bench::new("game-exit", "go*) echo 'info depth 1'; exit 0;;").await;
        searching.start_black(false).await;
        let result = searching.over().await;
        assert_eq!(result.reason, GameOverReason::EngineFailure);
        assert_eq!(result.winner, Some(White));
        assert_eq!(result.detail.as_deref(), Some("engine stopped responding"));

        let before = Bench::new("game-exit-before", "usinewgame) exit 0;;").await;
        let id = before.start_black(false).await;
        assert_eq!(before.over().await.reason, GameOverReason::EngineFailure);
        before.games.close(&id).await.expect("閉じる");
        assert_eq!(before.processes.count(), 0);
    }

    #[tokio::test]
    async fn a_search_that_cannot_start_ends_the_game() {
        let bench = Bench::new("game-no-search", "").await;
        let mut settings = game(human(), engine(&bench.path, false));
        settings.initial_moves = vec!["5e5d".to_string()];
        bench.start(settings).await;
        let result = bench.over().await;
        assert_eq!(result.reason, GameOverReason::EngineFailure);
        assert_eq!(result.winner, Some(Side::Black));
        let detail = result.detail.expect("説明");
        let text = "failed to start the search: Invalid engine state: refusing a position";
        assert!(detail.starts_with(text), "{detail}");
        until("gameover", || bench.count("gameover lose") == 1).await;
        assert_eq!(bench.processes.count(), 1);
    }

    #[tokio::test]
    async fn the_time_ends_without_an_action() {
        let bench = Bench::new("game-timeout", "").await;
        let mut settings = game(human(), human());
        settings.black_time = time(50, 0, 0);
        bench.start(settings).await;
        let result = bench.over().await;
        assert_eq!(result.reason, GameOverReason::Timeout);
        assert_eq!(result.winner, Some(White));
        tokio::time::sleep(TICK * 3).await;
        assert_eq!(bench.record.names(), ["turn", "over"]);
    }

    #[tokio::test]
    async fn two_engines_are_prepared_at_the_same_time() {
        let bench = Bench::new("game-parallel", "isready) sleep 0.6; echo readyok;;").await;
        let both = game(engine(&bench.path, false), engine(&bench.path, false));
        let started = Instant::now();
        bench.start(both).await;
        assert!(started.elapsed() < Duration::from_millis(1_150));
        assert_eq!(bench.starts(), 2);
    }

    #[tokio::test]
    async fn a_failed_start_leaves_no_engine() {
        let good = Bench::new("game-start-good", "").await;
        let bad = ScriptEngine::new("game-start-bad", "usi) exit 1;;").await;
        let refused = |black, white| {
            let (games, record) = (&good.games, good.record.clone());
            async move {
                games
                    .start(record, game(black, white))
                    .await
                    .expect_err("開始した")
            }
        };
        let one = refused(named("甲", &good.path), named("乙", &bad.path)).await;
        assert!(one.starts_with("failed to start 乙: "), "{one}");
        assert_eq!((good.starts(), good.processes.count()), (1, 0));
        let both = refused(named("甲", &bad.path), named("乙", &bad.path)).await;
        assert!(both.starts_with("failed to start 甲: "), "{both}");

        // 待機しているエンジンを使用した場合も、待機に戻さない。
        let id = good.start(game(human(), engine(&good.path, false))).await;
        good.games.close(&id).await.expect("閉じる");
        assert_eq!((good.starts(), good.processes.count()), (2, 1));
        refused(engine(&good.path, false), engine(&bad.path, false)).await;
        assert_eq!((good.starts(), good.processes.count()), (2, 0));

        let mut settings = game(human(), human());
        settings.start_sfen = "startpos".to_string();
        let invalid = good.games.start(good.record.clone(), settings).await;
        assert!(invalid.is_err());
        assert!(good.games.ids().is_empty());
    }

    #[tokio::test]
    async fn a_game_in_use_is_aborted_and_kept() {
        let bench = Bench::new("game-busy", "").await;
        let id = bench.start(game(human(), human())).await;
        let in_use = bench.games.session(&id).expect("対局");
        let busy = format!("the game is busy and could not be closed: {id}");
        assert_eq!(bench.games.close(&id).await, Err(busy));
        assert_eq!(bench.over().await.reason, GameOverReason::Aborted);
        assert_eq!(bench.games.close_all().await, std::slice::from_ref(&id));
        assert_eq!(bench.games.ids(), std::slice::from_ref(&id));
        let snapshot = bench.games.snapshot(&id).await.expect("状態");
        assert!(matches!(snapshot.phase, GamePhaseView::Over { .. }));
        drop(in_use);
        assert!(bench.games.close_all().await.is_empty());
        assert!(bench.games.ids().is_empty());
    }

    #[tokio::test]
    async fn a_close_that_is_dropped_leaves_no_record() {
        let bench = Bench::new("game-close-dropped", "stop) ;;").await;
        let id = bench.start_black(false).await;
        until("go", || bench.count(GO) == 1).await;
        let short = Duration::from_millis(200);
        let closed = tokio::time::timeout(short, bench.games.close(&id)).await;
        closed.expect_err("すぐに閉じた");
        assert!(bench.games.ids().is_empty());
        until("終了", || bench.processes.count() == 0).await;
    }

    #[tokio::test]
    async fn the_engine_of_a_dropped_game_does_not_keep_searching() {
        let bench = Bench::new("game-dropped", "").await;
        let id = bench.start_black(false).await;
        until("go", || bench.count(GO) == 1).await;
        bench.games.list().open.remove(&id);
        until("stop", || bench.count("stop") == 1).await;
        until("終了", || bench.processes.count() == 0).await;
    }

    #[test]
    fn the_engine_gets_all_the_settings_of_the_player() {
        let player = PlayerSpec::Engine {
            name: "n".to_string(),
            engine_path: "/engine".to_string(),
            work_dir: Some("/work".to_string()),
            options: vec![crate::engine::wire::SetOptionValue {
                name: "Threads".to_string(),
                value: "4".to_string(),
            }],
            eval_path: Some("/eval".to_string()),
            book: Some(crate::engine::wire::BookChoice {
                path: "/book.db".to_string(),
                use_in_analysis: false,
            }),
            ponder: true,
        };
        let spec = engine_spec(&player).expect("エンジン");
        assert_eq!(
            (spec.path.as_str(), spec.work_dir.as_deref()),
            ("/engine", Some("/work"))
        );
        assert_eq!(
            (spec.values.len(), spec.eval_path.as_deref()),
            (1, Some("/eval"))
        );
        assert_eq!(spec.book.map(|book| book.path).as_deref(), Some("/book.db"));
        assert_eq!(spec.purpose, Purpose::Game { ponder: true });
        assert_eq!(engine_spec(&human()), None);
    }
}
