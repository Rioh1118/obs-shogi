//! 1つの対局の状態と進行。指し手、裁定、探索の結果、時計のイベントが届く順序の違いを隠蔽する。

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tokio::sync::mpsc::WeakUnboundedSender;
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

use crate::engine::logging::shown;
use crate::engine::logging::LogThrottle;
use crate::engine::pool::{EnginePool, Parked, Role};
use crate::engine::protocol::UsiProtocol;
use crate::engine::registry::{EngineId, EngineProcess};
use crate::engine::types::{AnalysisResult, EngineError};

use super::clock::{ClockOutcome, GameClocks};
use super::events::GameEventSink;
use super::input::{
    derive_side_after, position_argument, validate_settings, validate_usi_move, MAX_PLIES,
};
use super::search::{
    run_search, PonderHit, SearchKind, SearchMessage, SearchOutcome, SearchRequest,
};
use super::stall::{stalled_turn, HasSpoken, IsEngine, Stall, TurnClock};
use super::start::{spawn_players, PlayerEngine, START_TIMEOUT};
use super::types::*;

const LOGT: &str = "obs_shogi::engine::game";

const TICK: Duration = Duration::from_millis(100);

const CLOCK_WARN_INTERVAL: Duration = Duration::from_secs(5);

const CLOCK_EMIT_INTERVAL: Duration = Duration::from_millis(500);

const RULING_TIMEOUT: Duration = Duration::from_secs(30);

/// 対局を閉じる処理で、全部の探索の停止を待つ上限
pub const CLOSE_IDLE_TIMEOUT: Duration = Duration::from_secs(10);

/// 対局を閉じる処理で、対局の中断を待つ上限
pub const CLOSE_ABORT_TIMEOUT: Duration = Duration::from_secs(8);

const CLOSE_POLL: Duration = Duration::from_millis(50);

/// 1つの対局。ドロップすると、対局のタスクと実行中の探索を終了する。エンジンのプロセスは残るので、対局を閉じる場合は
/// `close` を使用する
pub(super) struct GameSession {
    pub(super) id: GameId,
    tx: mpsc::UnboundedSender<Command>,
    engine_ids: Vec<EngineId>,
    engines: Vec<PlayerEngine>,
}

impl GameSession {
    /// エンジンを起動して、最初の手番を開始する。約束とエラーは `GameManager::start` と同じである。
    pub(super) async fn start(
        pool: &Arc<EnginePool>,
        events: Arc<dyn GameEventSink>,
        settings: GameSettings,
    ) -> Result<GameSession, String> {
        validate_settings(&settings)?;
        let side_to_move = derive_side_after(&settings, settings.initial_moves.len());

        let deadline = Instant::now() + START_TIMEOUT;
        let (engine_ids, engines) = spawn_players(pool, &settings, deadline).await?;

        let id = GameId::new(uuid::Uuid::new_v4().to_string());
        let (tx, rx) = mpsc::unbounded_channel();
        let [black_engine, white_engine] = engines;
        let process =
            |engine: &Option<PlayerEngine>| engine.as_ref().map(|e| Arc::clone(&e.process));
        let (black_process, white_process) = (process(&black_engine), process(&white_engine));

        let mut runner = Runner {
            id: id.clone(),
            events,
            clocks: GameClocks::new(settings.black_time, settings.white_time),
            players: [
                Player::new(settings.black.clone(), black_process),
                Player::new(settings.white.clone(), white_process),
            ],
            moves: settings.initial_moves.clone(),
            stop_ticks: CancellationToken::new(),
            settings,
            phase: Phase::Thinking { side: side_to_move },
            turn_clock: TurnClock::Running(Instant::now()),
            last_progress: Instant::now(),
            clock_warn: Mutex::new(LogThrottle::new(CLOCK_WARN_INTERVAL)),
            next_req: 0,
            last_clock_emit: Instant::now(),
            tx: tx.downgrade(),
        };

        runner.emit(GameEvent::TurnChanged {
            game_id: id.clone(),
            side: side_to_move,
            clocks: runner.clocks_view(),
        });
        runner.start_search(side_to_move);

        let stop_ticks = runner.stop_ticks.clone();
        tokio::spawn(run_loop(runner, rx));
        tokio::spawn(tick_loop(tx.downgrade(), stop_ticks));

        Ok(GameSession {
            id,
            tx,
            engine_ids,
            engines: black_engine.into_iter().chain(white_engine).collect(),
        })
    }

    pub(super) async fn submit_move(&self, side: Side, usi_move: String) -> Result<(), String> {
        self.request(|reply| Command::SubmitMove {
            side,
            usi_move,
            reply,
        })
        .await
    }

    pub(super) async fn continue_game(&self, moves: Vec<String>) -> Result<(), String> {
        self.request(|reply| Command::Continue { moves, reply })
            .await
    }

    pub(super) async fn end_by_rule(
        &self,
        winner: Option<Side>,
        detail: Option<String>,
    ) -> Result<(), String> {
        self.request(|reply| Command::EndByRule {
            winner,
            detail,
            reply,
        })
        .await
    }

    pub(super) async fn resign(&self, side: Side) -> Result<(), String> {
        self.request(|reply| Command::Resign { side, reply }).await
    }

    pub(super) async fn abort(&self) -> Result<(), String> {
        self.request(|reply| Command::Abort { reply }).await
    }

    pub(super) async fn snapshot(&self) -> Result<GameSnapshot, String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(Command::Snapshot { reply })
            .map_err(|_| ENDED.to_string())?;
        rx.await.map_err(|_| ENDED.to_string())
    }

    /// 対局の中断を、`CLOSE_ABORT_TIMEOUT` まで待つ。中断できない場合は、ログだけに記録する。
    pub(super) async fn abort_within_budget(&self) {
        match tokio::time::timeout(CLOSE_ABORT_TIMEOUT, self.abort()).await {
            Ok(Ok(())) => {}
            Ok(Err(e)) if e == ALREADY_OVER => {}
            Ok(Err(e)) => log::error!(
                target: LOGT,
                "close: the session task is gone game_id={} ({e})",
                self.id
            ),
            Err(_) => log::warn!(
                target: LOGT,
                "close: abort timed out; the session is stuck game_id={}",
                self.id
            ),
        }
    }

    /// 対局を中断して、全部の探索の停止を `CLOSE_IDLE_TIMEOUT` まで待つ。停止を確認できた場合はエンジンのプロセスを
    /// 待機させて、確認できない場合は終了させる。
    pub(super) async fn close(self, pool: &EnginePool) {
        self.abort_within_budget().await;

        let deadline = Instant::now() + CLOSE_IDLE_TIMEOUT;

        let mut idle = false;
        while !idle {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break;
            }
            match tokio::time::timeout(left, self.searches_idle()).await {
                Ok(Ok(true)) => idle = true,
                Ok(Err(_)) => break,
                Ok(Ok(false)) => tokio::time::sleep(CLOSE_POLL).await,
                Err(_) => break,
            }
        }

        if !idle {
            log::warn!(
                target: LOGT,
                "close: could not confirm searches idle game_id={}",
                self.id
            );
        }

        if !idle {
            pool.registry().shutdown_each(&self.engine_ids).await;
            return;
        }
        let GameSession { tx, engines, .. } = self;
        drop(tx);
        for engine in engines {
            pool.park(Parked {
                process: engine.process,
                origin: engine.origin,
                role: Role::Game,
                applied: engine.applied,
                after_game: true,
            })
            .await;
        }
    }

    async fn searches_idle(&self) -> Result<bool, String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(Command::SearchesIdle { reply })
            .map_err(|_| ENDED.to_string())?;
        rx.await.map_err(|_| ENDED.to_string())
    }

    async fn request<F>(&self, build: F) -> Result<(), String>
    where
        F: FnOnce(oneshot::Sender<Result<(), String>>) -> Command,
    {
        let (reply, rx) = oneshot::channel();
        self.tx.send(build(reply)).map_err(|_| ENDED.to_string())?;
        rx.await.map_err(|_| ENDED.to_string())?
    }
}

const ENDED: &str = "game session has ended";

enum Command {
    SubmitMove {
        side: Side,
        usi_move: String,
        reply: oneshot::Sender<Result<(), String>>,
    },
    Continue {
        moves: Vec<String>,
        reply: oneshot::Sender<Result<(), String>>,
    },
    EndByRule {
        winner: Option<Side>,
        detail: Option<String>,
        reply: oneshot::Sender<Result<(), String>>,
    },
    Resign {
        side: Side,
        reply: oneshot::Sender<Result<(), String>>,
    },
    Abort {
        reply: oneshot::Sender<Result<(), String>>,
    },
    Snapshot {
        reply: oneshot::Sender<GameSnapshot>,
    },
    SearchesIdle {
        reply: oneshot::Sender<bool>,
    },
    Search(SearchMessage),
    Tick,
}

struct Player {
    spec: PlayerSpec,
    engine: Option<Arc<EngineProcess>>,
    activity: Activity,
    ponderhit: Option<PonderHit>,
    has_spoken: bool,
}

impl Player {
    fn new(spec: PlayerSpec, engine: Option<Arc<EngineProcess>>) -> Self {
        Self {
            spec,
            engine,
            activity: Activity::Idle,
            ponderhit: None,
            has_spoken: false,
        }
    }

    fn ponder_enabled(&self) -> bool {
        matches!(self.spec, PlayerSpec::Engine { ponder: true, .. })
    }
}

enum Activity {
    Idle,
    Searching {
        req: u64,
        kind: SearchKind,
        cancel: CancellationToken,
    },
    Stopping {
        req: u64,
        restart: bool,
    },
    Unresponsive,
}

enum Handover {
    PonderHit,
    StopThenStart,
    StartNow,
    Unusable,
}

enum Phase {
    Thinking {
        side: Side,
    },
    AwaitingRuling {
        last_mover: Side,
        usi_move: String,
        ponder_move: Option<String>,
        since: Instant,
    },
    Over {
        result: GameResult,
    },
}

struct Runner {
    id: GameId,
    events: Arc<dyn GameEventSink>,
    settings: GameSettings,
    players: [Player; 2],
    clocks: GameClocks,
    moves: Vec<String>,
    stop_ticks: CancellationToken,
    phase: Phase,
    turn_clock: TurnClock,
    last_progress: Instant,
    next_req: u64,
    last_clock_emit: Instant,
    clock_warn: Mutex<LogThrottle>,

    tx: WeakUnboundedSender<Command>,
}

impl Drop for Runner {
    fn drop(&mut self) {
        for player in &self.players {
            if let Activity::Searching { cancel, .. } = &player.activity {
                cancel.cancel();
            }
        }
    }
}

async fn run_loop(mut runner: Runner, mut rx: mpsc::UnboundedReceiver<Command>) {
    while let Some(command) = rx.recv().await {
        runner.handle(command).await;
    }
    log::debug!(target: LOGT, "run_loop: ended game_id={}", runner.id);
}

async fn tick_loop(tx: WeakUnboundedSender<Command>, stop_ticks: CancellationToken) {
    let mut interval = tokio::time::interval(TICK);
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            _ = stop_ticks.cancelled() => return,
            _ = interval.tick() => {}
        }
        let Some(tx) = tx.upgrade() else {
            return;
        };
        if tx.send(Command::Tick).is_err() {
            return;
        }
    }
}

impl Runner {
    async fn handle(&mut self, command: Command) {
        match command {
            Command::SubmitMove {
                side,
                usi_move,
                reply,
            } => {
                let result = self.accept_human_move(side, usi_move).await;
                let _ = reply.send(result);
            }
            Command::Continue { moves, reply } => {
                let result = self.accept_continue(moves).await;
                let _ = reply.send(result);
            }
            Command::EndByRule {
                winner,
                detail,
                reply,
            } => {
                let result = self.accept_rule_end(winner, detail).await;
                let _ = reply.send(result);
            }
            Command::Resign { side, reply } => {
                let result = self.accept_resign(side).await;
                let _ = reply.send(result);
            }
            Command::Abort { reply } => {
                let result = if self.is_over() {
                    Err(ALREADY_OVER.to_string())
                } else {
                    self.finish(GameResult {
                        winner: None,
                        reason: GameOverReason::Aborted,
                        detail: None,
                    })
                    .await;
                    Ok(())
                };
                let _ = reply.send(result);
            }
            Command::Snapshot { reply } => {
                let _ = reply.send(self.snapshot());
            }
            Command::SearchesIdle { reply } => {
                let _ = reply.send(self.searches_idle());
            }
            Command::Search(SearchMessage::Info { side, req, result }) => {
                self.on_search_info(side, req, result)
            }
            Command::Search(SearchMessage::Outcome { side, req, outcome }) => {
                self.on_search_outcome(side, req, outcome).await
            }
            Command::Tick => self.on_tick().await,
        }
    }

    async fn accept_human_move(&mut self, side: Side, usi_move: String) -> Result<(), String> {
        if self.is_over() {
            return Err(ALREADY_OVER.to_string());
        }
        let Phase::Thinking { side: to_move } = self.phase else {
            return Err(PENDING_RULING.to_string());
        };
        if to_move != side {
            return Err(format!("it is not {side:?}'s turn"));
        }
        if self.player(side).spec.is_engine() {
            return Err("this side is played by an engine".to_string());
        }
        validate_usi_move(&usi_move)?;

        if self.decide_move(side, usi_move, None).await {
            return Ok(());
        }
        Err("the clock ran out before the move landed".to_string())
    }

    async fn accept_continue(&mut self, moves: Vec<String>) -> Result<(), String> {
        if self.is_over() {
            return Err(ALREADY_OVER.to_string());
        }
        let Phase::AwaitingRuling {
            last_mover,
            usi_move,
            ponder_move,
            since,
        } = &self.phase
        else {
            return Err("not awaiting a ruling".to_string());
        };
        log::debug!(
            target: LOGT,
            "ruling arrived after {}ms move={usi_move}",
            since.elapsed().as_millis()
        );
        let (last_mover, usi_move, ponder_move) =
            (*last_mover, usi_move.clone(), ponder_move.clone());

        if moves.len() != self.moves.len() + 1 || moves[..self.moves.len()] != self.moves[..] {
            return Err(format!(
                "move list is not the current one plus {usi_move} \
                 (have {} moves, got {})",
                self.moves.len(),
                moves.len()
            ));
        }
        if moves.last() != Some(&usi_move) {
            return Err(format!(
                "move list does not end with the move just decided ({usi_move})"
            ));
        }
        let next = last_mover.opponent();
        if derive_side_after(&self.settings, moves.len()) != next {
            return Err(format!(
                "move list length {} does not put {next:?} to move",
                moves.len()
            ));
        }
        validate_usi_move(&usi_move)?;

        if moves.len() > MAX_PLIES {
            self.finish(GameResult {
                winner: None,
                reason: GameOverReason::Rule,
                detail: Some(format!("the game reached the {MAX_PLIES} ply limit")),
            })
            .await;
            return Ok(());
        }

        self.moves = moves;
        self.phase = Phase::Thinking { side: next };
        self.turn_clock = TurnClock::Settling(Instant::now());

        self.hand_turn_to(next, &usi_move).await;

        if self.is_over() {
            return Ok(());
        }

        if let Some(ponder_move) = ponder_move {
            self.start_ponder(last_mover, ponder_move);
        }

        self.emit(GameEvent::TurnChanged {
            game_id: self.id.clone(),
            side: next,
            clocks: self.clocks_view(),
        });
        Ok(())
    }

    async fn accept_rule_end(
        &mut self,
        winner: Option<Side>,
        detail: Option<String>,
    ) -> Result<(), String> {
        if self.is_over() {
            return Err(ALREADY_OVER.to_string());
        }
        self.finish(GameResult {
            winner,
            reason: GameOverReason::Rule,
            detail,
        })
        .await;
        Ok(())
    }

    async fn accept_resign(&mut self, side: Side) -> Result<(), String> {
        if self.is_over() {
            return Err(ALREADY_OVER.to_string());
        }
        if self.player(side).spec.is_engine() {
            return Err("this side is played by an engine".to_string());
        }
        self.finish(GameResult {
            winner: Some(side.opponent()),
            reason: GameOverReason::Resign,
            detail: None,
        })
        .await;
        Ok(())
    }

    fn on_search_info(&mut self, side: Side, req: u64, result: AnalysisResult) {
        self.player_mut(side).has_spoken = true;

        if !self.is_to_move(side) {
            return;
        }

        if !self.is_current_search(side, req) {
            return;
        }

        self.last_progress = Instant::now();
        self.emit(GameEvent::SearchInfo {
            game_id: self.id.clone(),
            side,
            result,
        });
    }

    async fn on_search_outcome(&mut self, side: Side, req: u64, outcome: SearchOutcome) {
        let (accept, restart) = match &self.player(side).activity {
            Activity::Searching { req: current, .. } if *current == req => (true, false),
            Activity::Stopping {
                req: current,
                restart,
            } if *current == req => (false, *restart),
            _ => {
                log::debug!(target: LOGT, "stale search outcome side={side:?} req={req}");
                return;
            }
        };

        self.player_mut(side).activity = match outcome {
            SearchOutcome::StopTimedOut => Activity::Unresponsive,
            SearchOutcome::Move { .. }
            | SearchOutcome::Resign
            | SearchOutcome::DeclareWin
            | SearchOutcome::StoppedCleanly
            | SearchOutcome::Failed(_) => Activity::Idle,
        };

        if let Phase::Over { result } = &self.phase {
            let result = result.clone();
            if !matches!(self.player(side).activity, Activity::Unresponsive) {
                self.send_gameover(side, &result).await;
            }
            return;
        }

        match outcome {
            SearchOutcome::StopTimedOut => {
                log::error!(target: LOGT, "engine did not stop searching side={side:?}");
                self.finish(GameResult {
                    winner: Some(side.opponent()),
                    reason: GameOverReason::EngineFailure,
                    detail: Some(Stall::NotStopping.detail().to_string()),
                })
                .await;
                return;
            }
            SearchOutcome::Failed(message) => {
                log::error!(
                    target: LOGT,
                    "engine failed side={side:?}: {}",
                    shown(&message, MAX_DETAIL_LEN)
                );
                self.finish(GameResult {
                    winner: Some(side.opponent()),
                    reason: GameOverReason::EngineFailure,
                    detail: Some(message),
                })
                .await;
                return;
            }
            _ => {}
        }

        if !accept {
            if restart && self.is_to_move(side) {
                self.begin_turn();
                self.start_search(side);
            }
            return;
        }

        match outcome {
            SearchOutcome::StoppedCleanly
            | SearchOutcome::StopTimedOut
            | SearchOutcome::Failed(_) => {}
            SearchOutcome::Move { usi, ponder } => {
                if !self.is_to_move(side) {
                    return;
                }
                if let Err(e) = validate_usi_move(&usi) {
                    self.finish(GameResult {
                        winner: Some(side.opponent()),
                        reason: GameOverReason::EngineFailure,
                        detail: Some(format!("engine returned an unusable bestmove: {e}")),
                    })
                    .await;
                    return;
                }
                let ponder = ponder.filter(|m| validate_usi_move(m).is_ok());
                let _taken = self.decide_move(side, usi, ponder).await;
            }
            SearchOutcome::Resign => {
                if self.is_to_move(side) {
                    self.finish(GameResult {
                        winner: Some(side.opponent()),
                        reason: GameOverReason::Resign,
                        detail: None,
                    })
                    .await;
                }
            }
            SearchOutcome::DeclareWin => {
                if self.is_to_move(side) {
                    self.finish(GameResult {
                        winner: Some(side),
                        reason: GameOverReason::DeclareWin,
                        detail: None,
                    })
                    .await;
                }
            }
        }
    }

    async fn on_tick(&mut self) {
        match &self.phase {
            Phase::Thinking { side } => {
                let side = *side;

                if let Some(stall) = stalled_turn(
                    self.turn_clock,
                    self.clocks.budget_ms(side),
                    self.last_progress.elapsed(),
                    IsEngine(self.player(side).spec.is_engine()),
                    HasSpoken(self.player(side).has_spoken),
                ) {
                    self.finish(GameResult {
                        winner: Some(side.opponent()),
                        reason: GameOverReason::EngineFailure,
                        detail: Some(stall.detail().to_string()),
                    })
                    .await;
                    return;
                }

                if let Some((side, elapsed)) = self.running_clock() {
                    if self.clocks.get(side).has_expired(elapsed) && self.timeout_enforced(side) {
                        self.finish(GameResult {
                            winner: Some(side.opponent()),
                            reason: GameOverReason::Timeout,
                            detail: None,
                        })
                        .await;
                        return;
                    }
                }
            }
            Phase::AwaitingRuling { since, .. } => {
                if since.elapsed() >= RULING_TIMEOUT {
                    self.finish(GameResult {
                        winner: None,
                        reason: GameOverReason::RulingTimeout,
                        detail: Some("no ruling came back from the app".to_string()),
                    })
                    .await;
                }
                return;
            }
            Phase::Over { .. } => return,
        }

        if self.last_clock_emit.elapsed() >= CLOCK_EMIT_INTERVAL {
            self.last_clock_emit = Instant::now();
            self.emit(GameEvent::ClockUpdated {
                game_id: self.id.clone(),
                clocks: self.clocks_view(),
            });
        }
    }

    async fn decide_move(
        &mut self,
        mover: Side,
        usi_move: String,
        ponder_move: Option<String>,
    ) -> bool {
        let elapsed = self.running_clock().map_or(0, |(_, ms)| ms);
        let expired = self.clocks.get_mut(mover).consume(elapsed) == ClockOutcome::Expired;

        if expired && self.timeout_enforced(mover) {
            self.finish(GameResult {
                winner: Some(mover.opponent()),
                reason: GameOverReason::Timeout,
                detail: None,
            })
            .await;
            return false;
        }

        self.phase = Phase::AwaitingRuling {
            last_mover: mover,
            usi_move: usi_move.clone(),
            ponder_move,
            since: Instant::now(),
        };

        self.emit(GameEvent::MoveDecided {
            game_id: self.id.clone(),
            side: mover,
            usi_move,
            elapsed_ms: elapsed,
            clocks: self.clocks_view(),
        });
        true
    }

    async fn hand_turn_to(&mut self, side: Side, last_move: &str) {
        let handover = match &self.player(side).activity {
            Activity::Searching {
                kind: SearchKind::Ponder { ponder_move },
                ..
            } => {
                if ponder_move == last_move {
                    Handover::PonderHit
                } else {
                    Handover::StopThenStart
                }
            }
            Activity::Searching {
                kind: SearchKind::Search,
                ..
            } => {
                log::warn!(target: LOGT, "unexpected live search on idle side={side:?}");
                Handover::StopThenStart
            }
            Activity::Stopping { .. } => Handover::StopThenStart,
            Activity::Unresponsive => Handover::Unusable,
            Activity::Idle => Handover::StartNow,
        };

        match handover {
            Handover::PonderHit => {
                let sent = match (self.protocol(side), self.player_mut(side).ponderhit.take()) {
                    (Some(_), Some(ponderhit)) => ponderhit.send().await,
                    (Some(_), None) => Err(EngineError::InvalidState(
                        "a ponder search has no way to ask for ponderhit".to_string(),
                    )),
                    (None, _) => Ok(()),
                };
                match sent {
                    Ok(()) => {
                        if let Activity::Searching { kind, .. } =
                            &mut self.player_mut(side).activity
                        {
                            *kind = SearchKind::Search;
                        }
                        self.begin_turn();
                    }
                    Err(e) => {
                        log::warn!(target: LOGT, "ponderhit failed side={side:?}: {e}");
                        self.stop_then_start(side);
                    }
                }
            }
            Handover::StopThenStart => self.stop_then_start(side),
            Handover::StartNow => {
                self.begin_turn();
                self.start_search(side);
            }
            Handover::Unusable => {
                log::error!(target: LOGT, "handing the turn to an unresponsive engine side={side:?}");
                self.finish(GameResult {
                    winner: Some(side.opponent()),
                    reason: GameOverReason::EngineFailure,
                    detail: Some(Stall::NotStopping.detail().to_string()),
                })
                .await;
            }
        }
    }

    fn stop_then_start(&mut self, side: Side) {
        match &mut self.player_mut(side).activity {
            Activity::Searching { req, cancel, .. } => {
                cancel.cancel();
                let req = *req;
                self.player_mut(side).activity = Activity::Stopping { req, restart: true };
            }
            Activity::Stopping { restart, .. } => *restart = true,
            Activity::Idle => {
                self.begin_turn();
                self.start_search(side);
            }
            Activity::Unresponsive => {
                log::error!(target: LOGT, "cannot restart an unresponsive engine side={side:?}");
            }
        }
    }

    fn start_search(&mut self, side: Side) {
        if self.player(side).engine.is_none() {
            return;
        }
        self.spawn_search(side, SearchKind::Search);
    }

    fn start_ponder(&mut self, side: Side, ponder_move: String) {
        if self.player(side).engine.is_none() || !self.player(side).ponder_enabled() {
            return;
        }
        if !matches!(self.player(side).activity, Activity::Idle) {
            return;
        }
        self.spawn_search(side, SearchKind::Ponder { ponder_move });
    }

    fn spawn_search(&mut self, side: Side, kind: SearchKind) {
        self.next_req += 1;
        let req = self.next_req;
        let cancel = CancellationToken::new();

        let mut moves = self.moves.clone();
        let ponder = match &kind {
            SearchKind::Ponder { ponder_move } => {
                moves.push(ponder_move.clone());
                true
            }
            SearchKind::Search => false,
        };

        let mut params = self.clocks.think_params(side);
        let (ponderhit, ponderhit_asks) = if ponder {
            params.ponder = true;
            let (ponderhit, asks) = PonderHit::pair();
            (Some(ponderhit), Some(asks))
        } else {
            (None, None)
        };

        let request = SearchRequest {
            protocol: self
                .protocol(side)
                .expect("spawn_search は engine を持つ側にだけ呼ぶ"),
            side,
            req,
            position: position_argument(&self.settings.start_sfen, &moves),
            params,
            cancel: cancel.clone(),
            ponderhit: ponderhit_asks,
        };

        if !matches!(self.player(side).activity, Activity::Idle) {
            log::error!(target: LOGT, "spawn_search: the side is not idle side={side:?}");
            debug_assert!(false, "spawn_search は Idle の側にだけ呼ぶ");
            return;
        }

        let tx = self.tx.clone();
        tokio::spawn(async move {
            let (search_tx, mut search_rx) = mpsc::unbounded_channel();
            let forward = tokio::spawn(async move {
                while let Some(message) = search_rx.recv().await {
                    let Some(tx) = tx.upgrade() else {
                        return;
                    };
                    if tx.send(Command::Search(message)).is_err() {
                        return;
                    }
                }
            });
            run_search(request, search_tx).await;
            let _ = forward.await;
        });

        let player = self.player_mut(side);
        player.activity = Activity::Searching { req, kind, cancel };
        player.ponderhit = ponderhit;
    }

    async fn finish(&mut self, mut result: GameResult) {
        if self.is_over() {
            return;
        }

        result.detail = result.detail.map(|d| shown(&d, MAX_DETAIL_LEN));

        log::info!(target: LOGT, "{}", over_line(&self.id, &result));

        if let Some((side, elapsed)) = self.running_clock() {
            self.clocks.get_mut(side).charge(elapsed);
        }

        let mut idle_sides = Vec::new();
        for side in SIDES {
            match &mut self.player_mut(side).activity {
                Activity::Searching { cancel, .. } => cancel.cancel(),
                Activity::Stopping { restart, .. } => *restart = false,
                Activity::Unresponsive => {}
                Activity::Idle => idle_sides.push(side),
            }
        }

        self.phase = Phase::Over {
            result: result.clone(),
        };
        self.stop_ticks.cancel();

        self.emit(GameEvent::Over {
            game_id: self.id.clone(),
            result: result.clone(),
            clocks: self.clocks_view(),
        });

        for side in idle_sides {
            self.send_gameover(side, &result).await;
        }
    }

    async fn send_gameover(&self, side: Side, result: &GameResult) {
        let Some(protocol) = self.protocol(side) else {
            return;
        };
        let told = match result.winner {
            None => oxshogi_usi::GameResult::Draw,
            Some(winner) if winner == side => oxshogi_usi::GameResult::Win,
            Some(_) => oxshogi_usi::GameResult::Lose,
        };
        if let Err(e) = protocol.game_over(told).await {
            log::warn!(target: LOGT, "gameover failed side={side:?}: {e}");
        }
    }

    fn player(&self, side: Side) -> &Player {
        &self.players[side.index()]
    }

    fn player_mut(&mut self, side: Side) -> &mut Player {
        &mut self.players[side.index()]
    }

    fn protocol(&self, side: Side) -> Option<UsiProtocol> {
        self.player(side).engine.as_ref().map(|e| e.protocol())
    }

    fn searches_idle(&self) -> bool {
        SIDES.into_iter().all(|side| {
            !matches!(
                self.player(side).activity,
                Activity::Searching { .. } | Activity::Stopping { .. }
            )
        })
    }

    fn is_over(&self) -> bool {
        matches!(self.phase, Phase::Over { .. })
    }

    fn is_to_move(&self, side: Side) -> bool {
        matches!(self.phase, Phase::Thinking { side: s } if s == side)
    }

    fn is_current_search(&self, side: Side, req: u64) -> bool {
        matches!(
            self.player(side).activity,
            Activity::Searching { req: current, .. } if current == req
        )
    }

    fn timeout_enforced(&self, side: Side) -> bool {
        !self.player(side).spec.is_engine() || self.settings.enforce_engine_timeout
    }

    fn begin_turn(&mut self) {
        let now = Instant::now();
        self.turn_clock = TurnClock::Running(now);
        self.last_progress = now;
    }

    fn running_clock(&self) -> Option<(Side, u64)> {
        let Phase::Thinking { side } = self.phase else {
            return None;
        };
        let TurnClock::Running(started) = self.turn_clock else {
            return None;
        };
        Some((side, started.elapsed().as_millis() as u64))
    }

    fn clocks_view(&self) -> ClocksView {
        let Some(now) = now_epoch_ms() else {
            if self.clock_warn.lock().is_ok_and(|mut w| w.allow()) {
                log::warn!(target: LOGT, "clocks: wall clock is before the epoch");
            }
            return self.clocks.view(None, 0);
        };
        self.clocks.view(self.running_clock(), now)
    }

    fn snapshot(&self) -> GameSnapshot {
        let phase = match &self.phase {
            Phase::Thinking { side } => GamePhaseView::Thinking { side: *side },
            Phase::AwaitingRuling {
                last_mover,
                usi_move,
                ..
            } => GamePhaseView::AwaitingRuling {
                last_mover: *last_mover,
                usi_move: usi_move.clone(),
            },
            Phase::Over { result } => GamePhaseView::Over {
                result: result.clone(),
            },
        };

        GameSnapshot {
            game_id: self.id.clone(),
            black_name: self.settings.black.name().to_string(),
            white_name: self.settings.white.name().to_string(),
            phase,
            moves: self.moves.clone(),
            clocks: self.clocks_view(),
        }
    }

    fn emit(&self, event: GameEvent) {
        self.events.emit(event);
    }
}

fn over_line(id: &GameId, result: &GameResult) -> String {
    format!(
        "over game_id={id} reason={:?} winner={:?} detail={}",
        result.reason,
        result.winner,
        result
            .detail
            .as_deref()
            .map(|d| shown(d, MAX_DETAIL_LEN))
            .unwrap_or_else(|| "-".to_string())
    )
}

const ALREADY_OVER: &str = "game is already over";

const PENDING_RULING: &str = "a ruling is still pending; retry after continue_game";

const MAX_DETAIL_LEN: usize = 512;

fn now_epoch_ms() -> Option<u64> {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::super::events::{DiscardEvents, RecordedEvents};
    use super::super::fixtures::{long_ago, minutes, two_humans, HIRATE};
    use super::super::stall::{HARD_TURN_LIMIT, SEARCH_GRACE, SETTLE_TIMEOUT};
    use super::*;

    use crate::engine::logging::LOG_FILE_BUDGET;
    use crate::engine::registry::EngineRegistry;

    async fn start(settings: GameSettings) -> GameSession {
        GameSession::start(
            &Arc::new(EnginePool::new(Arc::new(EngineRegistry::new()))),
            Arc::new(DiscardEvents),
            settings,
        )
        .await
        .expect("人間だけの対局は起動できるはず")
    }

    fn phase_of(snapshot: &GameSnapshot) -> &GamePhaseView {
        &snapshot.phase
    }

    fn test_runner(tx: &mpsc::UnboundedSender<Command>) -> Runner {
        runner_with_events(tx, Arc::new(DiscardEvents))
    }

    fn runner_with_events(
        tx: &mpsc::UnboundedSender<Command>,
        events: Arc<dyn GameEventSink>,
    ) -> Runner {
        let settings = two_humans(vec![]);
        Runner {
            id: GameId::new("test".to_string()),
            events,
            clocks: GameClocks::new(settings.black_time, settings.white_time),
            players: [
                Player::new(settings.black.clone(), None),
                Player::new(settings.white.clone(), None),
            ],
            moves: Vec::new(),
            stop_ticks: CancellationToken::new(),
            settings,
            phase: Phase::Thinking { side: Side::Black },
            turn_clock: TurnClock::Running(Instant::now()),
            last_progress: Instant::now(),
            clock_warn: Mutex::new(LogThrottle::new(CLOCK_WARN_INTERVAL)),
            next_req: 0,
            last_clock_emit: Instant::now(),
            tx: tx.downgrade(),
        }
    }

    #[tokio::test]
    async fn the_longest_startable_game_can_still_take_a_move() {
        let longest = MAX_PLIES - 1;

        let mut settings = two_humans(vec![]);
        settings.initial_moves = vec!["7g7f".to_string(); longest];
        validate_settings(&settings).expect("1手指せる長さを断っている");

        settings.initial_moves.push("7g7f".to_string());
        validate_settings(&settings).expect_err("1手も指せない長さを通している");

        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.moves = vec!["7g7f".to_string(); longest];
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::White,
            usi_move: "7g7f".to_string(),
            ponder_move: None,
            since: Instant::now(),
        };
        runner
            .accept_continue(vec!["7g7f".to_string(); longest + 1])
            .await
            .expect("起動できた対局の最初の裁定を断っている");
    }

    #[tokio::test]
    async fn the_last_resort_limit_reaches_an_engine_that_never_spoke() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].spec = PlayerSpec::Engine {
            name: "黙ったエンジン".to_string(),
            engine_path: "/nonexistent".to_string(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path: None,
            book: None,
        };
        runner.players[Side::Black.index()].activity = searching(&cancel);
        assert!(!runner.players[Side::Black.index()].has_spoken);

        let budget = Duration::from_millis(runner.clocks.budget_ms(Side::Black));
        runner.turn_clock =
            TurnClock::Running(long_ago(budget + HARD_TURN_LIMIT + Duration::from_secs(1)));
        runner.last_progress = long_ago(budget + HARD_TURN_LIMIT + Duration::from_secs(1));

        runner.on_tick().await;

        match &runner.phase {
            Phase::Over { result } => assert_eq!(
                result.reason,
                GameOverReason::EngineFailure,
                "上限で落ちていない"
            ),
            _ => panic!("上限を超えたエンジンが落ちていない"),
        }
    }

    #[tokio::test]
    async fn a_move_that_the_clock_beat_is_not_reported_as_taken() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());
        runner.clocks = GameClocks::new(
            TimeLimit {
                main_ms: 1,
                byoyomi_ms: 0,
                increment_ms: 0,
            },
            minutes(10),
        );
        runner.turn_clock = TurnClock::Running(long_ago(Duration::from_secs(5)));

        let error = runner
            .accept_human_move(Side::Black, "7g7f".to_string())
            .await
            .expect_err("採られなかった手に Ok を返している");
        assert!(error.contains("clock"), "断る理由が変わっている: {error}");

        let seen = events.take();
        assert!(
            !seen
                .iter()
                .any(|e| matches!(e, GameEvent::MoveDecided { .. })),
            "採らなかったのに `moveDecided` を流している"
        );
        assert!(
            seen.iter().any(|e| matches!(e, GameEvent::Over { .. })),
            "終局が流れていない"
        );
    }

    #[tokio::test]
    async fn a_ruling_must_carry_the_whole_move_list() {
        let opening = ["7g7f", "3c3d", "2g2f", "8c8d"];

        let awaiting = |moves: &[&str]| {
            let (tx, _rx) = mpsc::unbounded_channel();
            let mut runner = test_runner(&tx);
            runner.moves = moves.iter().map(|m| m.to_string()).collect();
            runner.phase = Phase::AwaitingRuling {
                last_mover: Side::White,
                usi_move: "8c8d".to_string(),
                ponder_move: None,
                since: Instant::now(),
            };
            (runner, tx)
        };

        let (mut runner, _tx) = awaiting(&opening[..3]);
        assert!(
            runner
                .accept_continue(opening.iter().map(|m| m.to_string()).collect())
                .await
                .is_ok(),
            "棋譜の開始局面からの全手を断っている"
        );

        let (mut runner, _tx) = awaiting(&opening[..3]);
        let error = runner
            .accept_continue(vec!["2g2f".to_string(), "8c8d".to_string()])
            .await
            .expect_err("途中を落とした列を通している");
        assert!(error.contains("plus"), "断る理由が変わっている: {error}");

        let (mut runner, _tx) = awaiting(&opening[..3]);
        runner
            .accept_continue(vec![
                "7g7f".to_string(),
                "8c8d".to_string(),
                "2g2f".to_string(),
                "8c8d".to_string(),
            ])
            .await
            .expect_err("過去の手が入れ替わった列を通している");

        let (mut runner, _tx) = awaiting(&opening[..3]);
        let error = runner
            .accept_continue(vec!["7g7f".to_string(); MAX_PLIES + 1])
            .await
            .expect_err("食い違った長い列を終局として飲んでいる");
        assert!(error.contains("plus"), "断る理由が変わっている: {error}");
        assert!(
            !matches!(runner.phase, Phase::Over { .. }),
            "食い違いで終局している"
        );

        let full = vec!["7g7f".to_string(); MAX_PLIES];
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.moves = full.clone();
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::Black,
            usi_move: "7g7f".to_string(),
            ponder_move: None,
            since: Instant::now(),
        };
        let mut over_the_limit = full;
        over_the_limit.push("7g7f".to_string());
        runner
            .accept_continue(over_the_limit)
            .await
            .expect("上限を超えた列を断っている");
        match &runner.phase {
            Phase::Over { result } => {
                assert_eq!(result.reason, GameOverReason::Rule, "終局の理由が違う");
                assert!(
                    result
                        .detail
                        .as_deref()
                        .is_some_and(|d| d.contains("ply limit")),
                    "上限に当たったことが `detail` に残っていない: {:?}",
                    result.detail
                );
            }
            _ => panic!("上限に当たっても終局していない"),
        }
    }

    #[tokio::test]
    async fn dropping_the_runner_cancels_live_searches() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();

        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = Activity::Searching {
            req: 1,
            kind: SearchKind::Search,
            cancel: cancel.clone(),
        };

        assert!(!cancel.is_cancelled());
        drop(runner);
        assert!(
            cancel.is_cancelled(),
            "runner を drop しても探索が止まっていない"
        );
    }

    fn searching(cancel: &CancellationToken) -> Activity {
        Activity::Searching {
            req: 1,
            kind: SearchKind::Search,
            cancel: cancel.clone(),
        }
    }

    #[tokio::test]
    async fn a_move_from_a_stopped_search_is_not_taken() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 1,
            restart: true,
        };

        runner
            .on_search_outcome(
                Side::Black,
                1,
                SearchOutcome::Move {
                    usi: "2g2f".to_string(),
                    ponder: None,
                },
            )
            .await;

        assert!(
            matches!(runner.phase, Phase::Thinking { side: Side::Black }),
            "止めた探索の bestmove を着手として採った"
        );
    }

    #[tokio::test]
    async fn a_resign_from_a_stopped_search_does_not_end_the_game() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 1,
            restart: false,
        };

        runner
            .on_search_outcome(Side::Black, 1, SearchOutcome::Resign)
            .await;

        assert!(
            matches!(runner.phase, Phase::Thinking { .. }),
            "止めた探索の投了で終局した"
        );
    }

    #[tokio::test]
    async fn a_move_from_a_live_search_is_taken() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = searching(&cancel);

        runner
            .on_search_outcome(
                Side::Black,
                1,
                SearchOutcome::Move {
                    usi: "7g7f".to_string(),
                    ponder: None,
                },
            )
            .await;

        assert!(
            matches!(runner.phase, Phase::AwaitingRuling { .. }),
            "走っている探索の bestmove を採らなかった"
        );
    }

    #[tokio::test]
    async fn an_engine_that_will_not_stop_is_not_marked_idle() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = searching(&cancel);

        runner
            .on_search_outcome(Side::Black, 1, SearchOutcome::StopTimedOut)
            .await;

        assert!(matches!(
            runner.players[Side::Black.index()].activity,
            Activity::Unresponsive
        ));
        match &runner.phase {
            Phase::Over { result } => {
                assert_eq!(result.reason, GameOverReason::EngineFailure);
                assert_eq!(result.winner, Some(Side::White));
            }
            _ => panic!("終局していない"),
        }
    }

    #[tokio::test]
    async fn the_clock_does_not_run_while_a_stopped_search_is_settling() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 1,
            restart: true,
        };

        assert!(
            runner.running_clock().is_none(),
            "止め終わり待ちの間に時計が動いている"
        );
        assert!(
            runner.clocks_view().running.is_none(),
            "止め終わり待ちの間に尽きる時刻を出している"
        );
    }

    #[tokio::test]
    async fn settling_never_runs_the_clock_out() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        *runner.clocks.get_mut(Side::Black) =
            crate::engine::game::clock::SideClock::new(TimeLimit {
                main_ms: 1,
                byoyomi_ms: 0,
                increment_ms: 0,
            });
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 1,
            restart: true,
        };

        tokio::time::sleep(Duration::from_millis(50)).await;
        runner.handle(Command::Tick).await;

        assert!(
            matches!(runner.phase, Phase::Thinking { .. }),
            "止め終わり待ちの間に時間切れで終局した"
        );
    }

    #[tokio::test]
    async fn side_to_move_comes_from_the_sfen() {
        let game = start(two_humans(vec![])).await;
        let snapshot = game.snapshot().await.unwrap();
        assert!(matches!(
            phase_of(&snapshot),
            GamePhaseView::Thinking { side: Side::Black }
        ));
    }

    #[tokio::test]
    async fn initial_moves_flip_the_side_to_move() {
        let game = start(two_humans(vec!["7g7f"])).await;
        let snapshot = game.snapshot().await.unwrap();
        assert!(matches!(
            phase_of(&snapshot),
            GamePhaseView::Thinking { side: Side::White }
        ));
        assert_eq!(snapshot.moves, vec!["7g7f".to_string()]);
    }

    #[tokio::test]
    async fn a_decided_move_stops_the_game_until_the_app_rules_on_it() {
        let game = start(two_humans(vec![])).await;
        game.submit_move(Side::Black, "7g7f".to_string())
            .await
            .unwrap();

        let snapshot = game.snapshot().await.unwrap();
        match phase_of(&snapshot) {
            GamePhaseView::AwaitingRuling {
                last_mover,
                usi_move,
            } => {
                assert_eq!(*last_mover, Side::Black);
                assert_eq!(usi_move, "7g7f");
            }
            other => panic!("裁定待ちに入っていない: {other:?}"),
        }

        assert!(game
            .submit_move(Side::White, "3c3d".to_string())
            .await
            .is_err());

        assert!(snapshot.moves.is_empty());
    }

    #[tokio::test]
    async fn continue_hands_the_turn_over_and_takes_the_app_move_list() {
        let game = start(two_humans(vec![])).await;
        game.submit_move(Side::Black, "7g7f".to_string())
            .await
            .unwrap();
        game.continue_game(vec!["7g7f".to_string()]).await.unwrap();

        let snapshot = game.snapshot().await.unwrap();
        assert!(matches!(
            phase_of(&snapshot),
            GamePhaseView::Thinking { side: Side::White }
        ));
        assert_eq!(snapshot.moves, vec!["7g7f".to_string()]);
    }

    #[tokio::test]
    async fn continue_is_refused_when_the_list_does_not_end_with_the_decided_move() {
        let game = start(two_humans(vec![])).await;
        game.submit_move(Side::Black, "7g7f".to_string())
            .await
            .unwrap();

        assert!(game.continue_game(vec!["2g2f".to_string()]).await.is_err());
        assert!(matches!(
            phase_of(&game.snapshot().await.unwrap()),
            GamePhaseView::AwaitingRuling { .. }
        ));
    }

    #[tokio::test]
    async fn continue_is_refused_when_the_move_count_does_not_match_the_next_side() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.moves = vec!["3c3d".to_string()];
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::Black,
            usi_move: "7g7f".to_string(),
            ponder_move: None,
            since: Instant::now(),
        };

        let error = runner
            .accept_continue(vec!["3c3d".to_string(), "7g7f".to_string()])
            .await
            .expect_err("手番の導出と食い違う列を通している");
        assert!(
            error.contains("to move"),
            "偶奇の検算ではないところで断っている: {error}"
        );
    }

    #[tokio::test]
    async fn continue_is_refused_outside_a_ruling() {
        let game = start(two_humans(vec![])).await;
        assert!(game.continue_game(vec!["7g7f".to_string()]).await.is_err());
    }

    #[tokio::test]
    async fn a_move_from_the_side_not_to_move_is_refused() {
        let game = start(two_humans(vec![])).await;
        assert!(game
            .submit_move(Side::White, "3c3d".to_string())
            .await
            .is_err());
    }

    #[tokio::test]
    async fn end_by_rule_finishes_and_records_who_won() {
        let game = start(two_humans(vec![])).await;
        game.submit_move(Side::Black, "7g7f".to_string())
            .await
            .unwrap();
        game.end_by_rule(Some(Side::Black), Some("詰み".to_string()))
            .await
            .unwrap();

        match phase_of(&game.snapshot().await.unwrap()) {
            GamePhaseView::Over { result } => {
                assert_eq!(result.winner, Some(Side::Black));
                assert_eq!(result.reason, GameOverReason::Rule);
                assert_eq!(result.detail.as_deref(), Some("詰み"));
            }
            _ => panic!("終局していない"),
        }
        assert!(game.end_by_rule(None, None).await.is_err());
    }

    #[tokio::test]
    async fn resign_gives_the_win_to_the_opponent() {
        let game = start(two_humans(vec![])).await;
        game.resign(Side::Black).await.unwrap();

        match phase_of(&game.snapshot().await.unwrap()) {
            GamePhaseView::Over { result } => {
                assert_eq!(result.winner, Some(Side::White));
                assert_eq!(result.reason, GameOverReason::Resign);
            }
            _ => panic!("終局していない"),
        }
    }

    #[tokio::test]
    async fn abort_finishes_without_a_winner() {
        let game = start(two_humans(vec![])).await;
        game.abort().await.unwrap();

        match phase_of(&game.snapshot().await.unwrap()) {
            GamePhaseView::Over { result } => {
                assert_eq!(result.winner, None);
                assert_eq!(result.reason, GameOverReason::Aborted);
            }
            _ => panic!("終局していない"),
        }
    }

    #[tokio::test]
    async fn ruling_never_runs_the_clock_out() {
        let mut settings = two_humans(vec![]);
        settings.black_time = TimeLimit {
            main_ms: 100,
            byoyomi_ms: 0,
            increment_ms: 0,
        };
        let game = start(settings).await;
        game.submit_move(Side::Black, "7g7f".to_string())
            .await
            .unwrap();

        tokio::time::sleep(Duration::from_millis(400)).await;

        assert!(
            matches!(
                phase_of(&game.snapshot().await.unwrap()),
                GamePhaseView::AwaitingRuling { .. }
            ),
            "裁定待ちの間に時間切れにしてはいけない"
        );
    }

    #[tokio::test]
    async fn no_clock_is_running_while_the_app_is_ruling() {
        let game = start(two_humans(vec![])).await;
        game.submit_move(Side::Black, "7g7f".to_string())
            .await
            .unwrap();

        let clocks = game.snapshot().await.unwrap().clocks;
        assert!(
            clocks.running.is_none(),
            "裁定待ちなのに動いている時計が出ている"
        );
    }

    #[tokio::test]
    async fn no_clock_is_running_after_the_game_is_over() {
        let game = start(two_humans(vec![])).await;
        game.resign(Side::Black).await.unwrap();

        let snapshot = game.snapshot().await.unwrap();
        assert!(
            matches!(phase_of(&snapshot), GamePhaseView::Over { .. }),
            "終局していない"
        );
        assert!(
            snapshot.clocks.running.is_none(),
            "終局後なのに動いている時計が出ている"
        );
    }

    #[tokio::test]
    async fn the_side_to_move_carries_a_deadline() {
        let game = start(two_humans(vec![])).await;

        let clocks = game.snapshot().await.unwrap().clocks;
        let running = clocks.running.expect("手番側の時計が出ていない");
        assert_eq!(running.side, Side::Black);

        let now = now_epoch_ms().expect("テストの実行中に壁時計が epoch より前になった");
        let left = running.main_zero_at.saturating_sub(now);
        assert!(
            (595_000..=600_000).contains(&left),
            "尽きる時刻が持ち時間と合っていない: {left}ms"
        );
        assert_eq!(running.byoyomi_zero_at, running.main_zero_at);
    }

    #[tokio::test]
    async fn running_out_of_time_ends_the_game() {
        let mut settings = two_humans(vec![]);
        settings.black_time = TimeLimit {
            main_ms: 50,
            byoyomi_ms: 0,
            increment_ms: 0,
        };
        let game = start(settings).await;

        let mut over = None;
        for _ in 0..40 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            let snapshot = game.snapshot().await.unwrap();
            if let GamePhaseView::Over { result: r } = phase_of(&snapshot) {
                over = Some((r.clone(), snapshot.clocks));
                break;
            }
        }

        let (result, clocks) = over.expect("持ち時間が尽きても終局しなかった");
        assert_eq!(result.reason, GameOverReason::Timeout);
        assert_eq!(result.winner, Some(Side::White));

        assert_eq!(
            clocks.black.main_ms, 0,
            "時間切れで負けた側の残り時間が 0 になっていない"
        );
        assert!(clocks.running.is_none(), "終局後に動いている時計がある");
    }

    #[test]
    fn the_watchdogs_are_ordered() {
        use crate::engine::game::search::SEARCH_STOP_GRACE;
        use crate::engine::protocol::WRITE_TIMEOUT;

        assert!(
            SETTLE_TIMEOUT > WRITE_TIMEOUT + SEARCH_STOP_GRACE,
            "SETTLE_TIMEOUT({SETTLE_TIMEOUT:?}) が WRITE_TIMEOUT + SEARCH_STOP_GRACE 以下"
        );

        assert!(
            CLOSE_IDLE_TIMEOUT > WRITE_TIMEOUT + SEARCH_STOP_GRACE,
            "CLOSE_IDLE_TIMEOUT({CLOSE_IDLE_TIMEOUT:?}) が WRITE_TIMEOUT + SEARCH_STOP_GRACE 以下"
        );

        assert!(
            CLOSE_ABORT_TIMEOUT > WRITE_TIMEOUT * (SIDES.len() as u32 + 1),
            "CLOSE_ABORT_TIMEOUT({CLOSE_ABORT_TIMEOUT:?}) が、列の先客と `gameover` を書き切れる長さに足りない"
        );

        assert!(
            SEARCH_GRACE > SETTLE_TIMEOUT,
            "SEARCH_GRACE({SEARCH_GRACE:?}) が SETTLE_TIMEOUT({SETTLE_TIMEOUT:?}) 以下"
        );

        assert!(
            HARD_TURN_LIMIT > SEARCH_GRACE,
            "HARD_TURN_LIMIT({HARD_TURN_LIMIT:?}) が SEARCH_GRACE 以下"
        );
    }

    #[tokio::test]
    async fn settling_forever_ends_the_game() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 1,
            restart: false,
        };
        runner.turn_clock = TurnClock::Settling(
            Instant::now()
                .checked_sub(SETTLE_TIMEOUT)
                .expect("起動直後で `Instant` を遡れない"),
        );
        drop(cancel);

        assert!(runner.running_clock().is_none());

        runner.on_tick().await;

        match &runner.phase {
            Phase::Over { result } => {
                assert_eq!(result.reason, GameOverReason::EngineFailure);
                assert_eq!(result.winner, Some(Side::White));
            }
            _ => panic!("止め終わり待ちのまま固まっている"),
        }
    }

    #[tokio::test]
    async fn a_resign_from_a_live_search_ends_the_game() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = searching(&cancel);

        runner
            .on_search_outcome(Side::Black, 1, SearchOutcome::Resign)
            .await;

        match &runner.phase {
            Phase::Over { result } => {
                assert_eq!(result.reason, GameOverReason::Resign);
                assert_eq!(result.winner, Some(Side::White));
            }
            _ => panic!("投了で終局していない"),
        }
    }

    // TODO(#377): `Over` を発行した後に、`gameover` を書き込むことを検査する。
    #[tokio::test]
    async fn ending_the_game_emits_over_with_the_clock_stopped() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());
        runner.players[Side::Black.index()].activity = searching(&cancel);

        runner
            .on_search_outcome(Side::Black, 1, SearchOutcome::Resign)
            .await;

        let seen = events.take();
        let over = seen
            .iter()
            .find(|e| matches!(e, GameEvent::Over { .. }))
            .expect("終局を知らせていない");

        let GameEvent::Over { result, clocks, .. } = over else {
            unreachable!("`Over` を探して当てている");
        };
        assert_eq!(result.reason, GameOverReason::Resign);
        assert_eq!(result.winner, Some(Side::White));
        assert!(
            clocks.running.is_none(),
            "終局を知らせる時点で動いている時計がある"
        );
    }

    #[tokio::test]
    async fn a_ponder_that_missed_is_stopped_and_restarted() {
        let (tx, _rx) = mpsc::unbounded_channel();

        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = Activity::Searching {
            req: 1,
            kind: SearchKind::Ponder {
                ponder_move: "7g7f".to_string(),
            },
            cancel: cancel.clone(),
        };
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.hand_turn_to(Side::White, "7g7f").await;

        assert!(
            matches!(
                runner.players[Side::White.index()].activity,
                Activity::Searching {
                    kind: SearchKind::Search,
                    ..
                }
            ),
            "読み当たりなのに本番の思考へ昇格していない"
        );
        assert!(
            matches!(runner.turn_clock, TurnClock::Running(_)),
            "読み当たりなのに時計が動き出していない"
        );
        assert!(!cancel.is_cancelled(), "読み当たりなのに探索を止めた");

        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = Activity::Searching {
            req: 1,
            kind: SearchKind::Ponder {
                ponder_move: "7g7f".to_string(),
            },
            cancel: cancel.clone(),
        };
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.hand_turn_to(Side::White, "2g2f").await;

        assert!(
            matches!(
                runner.players[Side::White.index()].activity,
                Activity::Stopping { restart: true, .. }
            ),
            "読み外れなのに止めて始め直していない"
        );
        assert!(cancel.is_cancelled(), "読み外れなのに探索を止めていない");
        assert!(
            matches!(runner.turn_clock, TurnClock::Settling(_)),
            "まだ `go` を出していないのに時計が動いている"
        );
    }

    #[tokio::test]
    async fn handing_the_turn_covers_every_activity() {
        let (tx, _rx) = mpsc::unbounded_channel();

        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = Activity::Searching {
            req: 1,
            kind: SearchKind::Search,
            cancel: cancel.clone(),
        };
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.hand_turn_to(Side::White, "7g7f").await;

        assert!(
            matches!(
                runner.players[Side::White.index()].activity,
                Activity::Stopping { restart: true, .. }
            ),
            "本番の思考をしている側に、止めずに手番を渡した"
        );
        assert!(cancel.is_cancelled(), "本番の思考を止めていない");
        assert!(
            matches!(runner.turn_clock, TurnClock::Settling(_)),
            "まだ `go` を出していないのに時計が動いている"
        );

        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = Activity::Stopping {
            req: 1,
            restart: false,
        };
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.hand_turn_to(Side::White, "7g7f").await;

        assert!(
            matches!(
                runner.players[Side::White.index()].activity,
                Activity::Stopping { restart: true, .. }
            ),
            "止め終わった後に `go` を出し直すフラグ（`restart`）が立っていない"
        );

        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = Activity::Unresponsive;
        runner.hand_turn_to(Side::White, "7g7f").await;

        let Phase::Over { result } = &runner.phase else {
            panic!("応答しないエンジンに手番を渡した");
        };
        assert_eq!(result.reason, GameOverReason::EngineFailure);
        assert_eq!(
            result.winner,
            Some(Side::Black),
            "勝ちが相手側になっていない"
        );

        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = Activity::Idle;
        runner.turn_clock = TurnClock::Settling(Instant::now());
        runner.hand_turn_to(Side::White, "7g7f").await;

        assert!(
            matches!(runner.turn_clock, TurnClock::Running(_)),
            "何も走っていない側に渡したのに時計が動き出していない"
        );
    }

    #[tokio::test]
    async fn ending_the_game_stops_the_tick() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        assert!(
            !runner.stop_ticks.is_cancelled(),
            "始まる前から拍が止まっている"
        );

        runner
            .finish(GameResult {
                winner: None,
                reason: GameOverReason::Aborted,
                detail: None,
            })
            .await;

        assert!(
            runner.stop_ticks.is_cancelled(),
            "終局したのに拍が止まっていない"
        );
    }

    #[tokio::test]
    async fn a_long_detail_is_trimmed_instead_of_refused() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);

        runner
            .accept_rule_end(Some(Side::Black), Some("x".repeat(300_000)))
            .await
            .expect("長すぎる説明で裁定を断っている");

        let Phase::Over { result } = &runner.phase else {
            panic!("終局していない");
        };
        assert_eq!(result.winner, Some(Side::Black), "勝敗が消えている");
        let detail = result.detail.as_deref().expect("説明が消えている");
        assert!(
            detail.chars().count() <= MAX_DETAIL_LEN + 1,
            "切り詰めていない: {} 文字",
            detail.chars().count()
        );
    }

    #[tokio::test]
    async fn every_way_into_finish_trims_the_detail() {
        const SHARE: u128 = 50;

        let (tx, _rx) = mpsc::unbounded_channel();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());

        runner
            .finish(GameResult {
                winner: Some(Side::White),
                reason: GameOverReason::EngineFailure,
                detail: Some("x".repeat(300_000)),
            })
            .await;

        let Phase::Over { result } = &runner.phase else {
            panic!("終局していない");
        };
        let detail = result.detail.as_deref().expect("説明が消えている");
        assert!(
            detail.chars().count() <= MAX_DETAIL_LEN + 1,
            "`phase` の説明を切り詰めていない: {} 文字",
            detail.chars().count()
        );

        let line = over_line(&runner.id, result);
        assert!(
            line.len() as u128 * SHARE <= LOG_FILE_BUDGET,
            "終局の1行が予算の1/{SHARE} を超える（{} バイト）",
            line.len()
        );

        let over = events
            .take()
            .into_iter()
            .find_map(|event| match event {
                GameEvent::Over { result, .. } => Some(result),
                _ => None,
            })
            .expect("`Over` が出ていない");
        let emitted = over.detail.as_deref().expect("説明が消えている");
        assert_eq!(emitted, detail, "イベントと写しで説明が食い違っている");

        assert!(
            line.ends_with(&format!("detail={detail}")),
            "ログと写しで説明が食い違っている: {line:.80}"
        );
    }

    #[test]
    fn an_over_line_cannot_rotate_the_log() {
        const SHARE: u128 = 50;

        let detail = "\u{10ffff}".repeat(MAX_DETAIL_LEN * 2);
        assert!(
            shown(&detail, MAX_DETAIL_LEN)
                .chars()
                .rev()
                .skip(1)
                .all(|c| c.len_utf8() == 4),
            "最悪の文字が潰されている。詰める文字を選び直すこと"
        );
        let line = over_line(
            &worst_game_id(),
            &GameResult {
                winner: Some(Side::White),
                reason: GameOverReason::EngineFailure,
                detail: Some(detail),
            },
        );

        assert!(
            line.len() as u128 * SHARE <= LOG_FILE_BUDGET,
            "終局の1行が予算の1/{SHARE} を超える（{} バイト）",
            line.len()
        );
    }

    #[tokio::test]
    async fn a_finished_game_refuses_every_move_and_verdict_the_same_way() {
        let (tx, _rx) = mpsc::unbounded_channel();

        for command in ["abort", "resign", "end_by_rule", "submit_move", "continue"] {
            let mut runner = test_runner(&tx);
            runner
                .finish(GameResult {
                    winner: Some(Side::Black),
                    reason: GameOverReason::Timeout,
                    detail: None,
                })
                .await;

            let result = match command {
                "abort" => {
                    let (reply, rx) = oneshot::channel();
                    runner.handle(Command::Abort { reply }).await;
                    rx.await.expect("返事が来ない")
                }
                "resign" => runner.accept_resign(Side::Black).await,
                "submit_move" => {
                    runner
                        .accept_human_move(Side::Black, "7g7f".to_string())
                        .await
                }
                "continue" => runner.accept_continue(vec!["7g7f".to_string()]).await,
                _ => runner.accept_rule_end(None, None).await,
            };

            assert_eq!(
                result.as_ref().err().map(String::as_str),
                Some(ALREADY_OVER),
                "{command} の断り方が揃っていない"
            );
        }
    }

    #[tokio::test]
    async fn a_move_during_a_pending_ruling_is_refused_differently() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::Black,
            usi_move: "7g7f".to_string(),
            ponder_move: None,
            since: Instant::now(),
        };

        let error = runner
            .accept_human_move(Side::White, "3c3d".to_string())
            .await
            .expect_err("裁定待ちの着手を通している");

        assert_ne!(error, ALREADY_OVER, "終局と同じ文言で断っている");
        assert_eq!(error, PENDING_RULING, "断り方が変わっている");
    }

    #[tokio::test]
    async fn finishing_twice_only_tells_the_app_once() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());

        for reason in [GameOverReason::Timeout, GameOverReason::Aborted] {
            runner
                .finish(GameResult {
                    winner: None,
                    reason,
                    detail: None,
                })
                .await;
        }

        let overs = events
            .take()
            .into_iter()
            .filter(|e| matches!(e, GameEvent::Over { .. }))
            .count();
        assert_eq!(overs, 1, "終局が {overs} 回流れた");
    }

    #[tokio::test]
    async fn a_seat_played_by_an_engine_refuses_human_moves_and_resignations() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].spec = PlayerSpec::Engine {
            name: "エンジン".to_string(),
            engine_path: "/nonexistent".to_string(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path: None,
            book: None,
        };

        runner
            .accept_human_move(Side::Black, "7g7f".to_string())
            .await
            .expect_err("エンジンが指す側に人間の着手を通している");
        runner
            .accept_resign(Side::Black)
            .await
            .expect_err("エンジンが指す側に人間の投了を通している");
    }

    #[tokio::test]
    async fn a_bestmove_from_the_side_that_is_only_pondering_is_not_taken() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());
        runner.players[Side::White.index()].activity = searching(&cancel);

        runner
            .on_search_outcome(
                Side::White,
                1,
                SearchOutcome::Move {
                    usi: "8c8d".to_string(),
                    ponder: None,
                },
            )
            .await;

        assert!(
            matches!(runner.phase, Phase::Thinking { side: Side::Black }),
            "先読み側の `bestmove` を着手として採った"
        );
        assert!(
            !events
                .take()
                .iter()
                .any(|e| matches!(e, GameEvent::MoveDecided { .. })),
            "先読み側の手を `moveDecided` として流している"
        );
    }

    #[test]
    fn a_search_that_is_still_settling_is_not_idle() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 1,
            restart: false,
        };

        assert!(
            !runner.searches_idle(),
            "止め終わり待ちの探索を「走っていない」と数えた"
        );
    }

    #[tokio::test]
    async fn an_engine_never_loses_on_time_unless_the_app_asked_for_it() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].spec = PlayerSpec::Engine {
            name: "長考するエンジン".to_string(),
            engine_path: "/nonexistent".to_string(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path: None,
            book: None,
        };
        runner.players[Side::Black.index()].has_spoken = true;
        runner.players[Side::Black.index()].activity = searching(&cancel);
        assert!(!runner.settings.enforce_engine_timeout, "既定は偽のはず");

        let budget = runner.clocks.budget_ms(Side::Black);
        runner.turn_clock = TurnClock::Running(long_ago(
            Duration::from_millis(budget) + Duration::from_secs(1),
        ));
        runner.last_progress = Instant::now();

        runner.on_tick().await;
        assert!(!runner.is_over(), "持ち時間を過ぎただけで終局している");

        runner
            .on_search_outcome(
                Side::Black,
                1,
                SearchOutcome::Move {
                    usi: "7g7f".to_string(),
                    ponder: None,
                },
            )
            .await;
        assert!(
            matches!(runner.phase, Phase::AwaitingRuling { .. }),
            "持ち時間を過ぎた後の手を捨てている"
        );
    }

    #[tokio::test]
    async fn handing_the_turn_to_an_unresponsive_engine_ends_the_game_and_stops_there() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());
        runner.players[Side::White.index()].activity = Activity::Unresponsive;
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::Black,
            usi_move: "7g7f".to_string(),
            ponder_move: Some("8c8d".to_string()),
            since: Instant::now(),
        };

        runner
            .accept_continue(vec!["7g7f".to_string()])
            .await
            .expect("正しい列を断っている");

        assert!(
            runner.is_over(),
            "応答しないエンジンへ手番を渡して進めている"
        );
        assert!(
            !events
                .take()
                .iter()
                .any(|e| matches!(e, GameEvent::TurnChanged { .. })),
            "終局した後に手番が変わったことにしている"
        );
    }

    #[tokio::test]
    async fn stopping_a_search_cancels_it_and_sets_the_right_restart() {
        let (tx, _rx) = mpsc::unbounded_channel();

        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = searching(&cancel);
        runner.stop_then_start(Side::Black);
        assert!(cancel.is_cancelled(), "止めるのに cancel を撃っていない");
        assert!(
            matches!(
                runner.players[Side::Black.index()].activity,
                Activity::Stopping { restart: true, .. }
            ),
            "始め直すフラグ（`restart`）が立っていない"
        );

        runner.players[Side::Black.index()].activity = Activity::Stopping {
            req: 5,
            restart: false,
        };
        runner.stop_then_start(Side::Black);
        assert!(matches!(
            runner.players[Side::Black.index()].activity,
            Activity::Stopping {
                req: 5,
                restart: true
            }
        ));

        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = searching(&cancel);
        runner.players[Side::White.index()].activity = Activity::Stopping {
            req: 9,
            restart: true,
        };
        runner
            .finish(GameResult {
                winner: None,
                reason: GameOverReason::Aborted,
                detail: None,
            })
            .await;
        assert!(cancel.is_cancelled(), "終局で探索を止めていない");
        assert!(
            matches!(
                runner.players[Side::White.index()].activity,
                Activity::Stopping { restart: false, .. }
            ),
            "終局したのに始め直すフラグ（`restart`）が立ったまま"
        );
    }

    #[test]
    fn info_from_the_side_that_is_only_pondering_is_not_shown() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());
        runner.players[Side::White.index()].activity = searching(&cancel);

        runner.on_search_info(Side::White, 1, AnalysisResult::default());

        assert!(
            !events
                .take()
                .iter()
                .any(|e| matches!(e, GameEvent::SearchInfo { .. })),
            "先読み中の読み筋を現局面のものとして流している"
        );
    }

    #[tokio::test]
    async fn taking_a_ruling_stops_the_clock_until_the_search_starts() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::White.index()].activity = searching(&cancel);
        runner.turn_clock = TurnClock::Running(long_ago(Duration::from_secs(30)));
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::Black,
            usi_move: "7g7f".to_string(),
            ponder_move: None,
            since: Instant::now(),
        };

        runner
            .accept_continue(vec!["7g7f".to_string()])
            .await
            .expect("正しい列を断っている");

        assert!(
            runner.running_clock().is_none(),
            "裁定を通した直後に時計が動いている（前の手番の経過が新しい手番へ請求される）"
        );
    }

    #[tokio::test]
    async fn a_ruling_that_never_comes_back_ends_the_game_as_an_app_failure() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let mut runner = test_runner(&tx);
        runner.phase = Phase::AwaitingRuling {
            last_mover: Side::Black,
            usi_move: "7g7f".to_string(),
            ponder_move: None,
            since: long_ago(RULING_TIMEOUT),
        };

        runner.on_tick().await;

        match &runner.phase {
            Phase::Over { result } => {
                assert_eq!(
                    result.reason,
                    GameOverReason::RulingTimeout,
                    "終局の理由が違う。利用者の中断と同じ値にしないこと"
                );
                assert!(
                    result.winner.is_none(),
                    "裁定が返らないのに勝敗が付いている"
                );
            }
            _ => panic!("裁定が返らないまま留まっている"),
        }
    }

    #[test]
    fn info_from_a_stopped_search_is_not_shown() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let events = Arc::new(RecordedEvents::default());
        let mut runner = runner_with_events(&tx, events.clone());
        runner.players[Side::Black.index()].activity = searching(&cancel);

        runner.on_search_info(Side::Black, 2, AnalysisResult::default());
        assert!(events.take().is_empty(), "世代の合わない読み筋を流している");

        assert!(
            runner.players[Side::Black.index()].has_spoken,
            "落とした `info` を、喋った証拠として数えていない"
        );

        runner.on_search_info(Side::Black, 1, AnalysisResult::default());
        assert!(
            events
                .take()
                .iter()
                .any(|e| matches!(e, GameEvent::SearchInfo { .. })),
            "いまの探索の読み筋が流れていない"
        );
    }

    // TODO(#377): `gameover` を書き込むことを検査する。
    #[tokio::test]
    async fn a_bestmove_after_the_game_ended_returns_the_engine_to_idle() {
        let (tx, _rx) = mpsc::unbounded_channel();
        let cancel = CancellationToken::new();
        let mut runner = test_runner(&tx);
        runner.players[Side::Black.index()].activity = searching(&cancel);
        runner.phase = Phase::Over {
            result: GameResult {
                winner: Some(Side::White),
                reason: GameOverReason::Resign,
                detail: None,
            },
        };

        runner
            .on_search_outcome(
                Side::Black,
                1,
                SearchOutcome::Move {
                    usi: "7g7f".to_string(),
                    ponder: None,
                },
            )
            .await;

        assert!(
            matches!(runner.players[Side::Black.index()].activity, Activity::Idle),
            "終局後の `bestmove` で `A0` に戻っていない"
        );
    }

    #[cfg(unix)]
    mod with_an_engine {
        use super::*;
        use crate::engine::game::search::SEARCH_STOP_GRACE;
        use crate::engine::registry::script::place_script;
        use std::path::{Path, PathBuf};

        const WAIT: Duration = Duration::from_secs(20);
        const POLL: Duration = Duration::from_millis(10);
        const QUIET: Duration = Duration::from_millis(300);

        struct Answers {
            on_go: &'static str,
            on_ponder: &'static str,
            on_stop: &'static str,
            on_ponderhit: &'static str,
        }

        impl Default for Answers {
            fn default() -> Self {
                Self {
                    on_go: "echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'; echo 'bestmove 7g7f ponder 3c3d'",
                    on_ponder: ":",
                    on_stop: ":",
                    on_ponderhit: ":",
                }
            }
        }

        fn script(answers: &Answers) -> String {
            let Answers {
                on_go,
                on_ponder,
                on_stop,
                on_ponderhit,
            } = answers;
            format!(
                r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Player\nusiok\n' ;;
    isready) echo readyok ;;
    position*) pos="$line" ;;
    'go ponder'*) {on_ponder} ;;
    go*) {on_go} ;;
    stop) {on_stop} ;;
    ponderhit) {on_ponderhit} ;;
    quit) exit 0 ;;
  esac
done"#
            )
        }

        fn engine_against_human(path: &Path, ponder: bool) -> GameSettings {
            GameSettings {
                black: PlayerSpec::Engine {
                    name: "台本".to_string(),
                    engine_path: path.to_str().expect("パス").to_string(),
                    work_dir: None,
                    options: Vec::new(),
                    ponder,
                    eval_path: None,
                    book: None,
                },
                ..two_humans(vec![])
            }
        }

        struct Game {
            session: GameSession,
            pool: Arc<EnginePool>,
            recorded: Arc<RecordedEvents>,
            events: Vec<GameEvent>,
            dir: PathBuf,
        }

        impl Game {
            async fn start(name: &str, answers: &Answers, ponder: bool) -> Game {
                let dir = test_support::dir::temp_dir(name);
                let path = place_script(&dir, "engine.sh", &script(answers)).await;
                let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
                let recorded = Arc::new(RecordedEvents::default());
                let session = GameSession::start(
                    &pool,
                    Arc::clone(&recorded) as Arc<dyn GameEventSink>,
                    engine_against_human(&path, ponder),
                )
                .await
                .expect("台本のエンジンで対局を始められる");
                Game {
                    session,
                    pool,
                    recorded,
                    events: Vec::new(),
                    dir,
                }
            }

            async fn wait_for(
                &mut self,
                what: &str,
                matches: impl Fn(&GameEvent) -> bool,
            ) -> GameEvent {
                let deadline = Instant::now() + WAIT;
                loop {
                    self.events.extend(self.recorded.take());
                    if let Some(found) = self.events.iter().find(|e| matches(e)) {
                        return found.clone();
                    }
                    assert!(Instant::now() < deadline, "上限内に出ない: {what}");
                    tokio::time::sleep(POLL).await;
                }
            }

            async fn wait_for_move(&mut self, side: Side) -> String {
                let event = self
                    .wait_for(
                        "手が決まる",
                        |e| matches!(e, GameEvent::MoveDecided { side: s, .. } if *s == side),
                    )
                    .await;
                let GameEvent::MoveDecided { usi_move, .. } = event else {
                    unreachable!("`wait_for` が当てたのは `MoveDecided`")
                };
                self.events.clear();
                usi_move
            }

            async fn wait_for_over(&mut self) -> GameResult {
                let event = self
                    .wait_for("終局", |e| matches!(e, GameEvent::Over { .. }))
                    .await;
                let GameEvent::Over { result, .. } = event else {
                    unreachable!("`wait_for` が当てたのは `Over`")
                };
                result
            }

            fn seen(&self) -> Vec<String> {
                std::fs::read_to_string(self.dir.join("seen.log"))
                    .unwrap_or_default()
                    .lines()
                    .map(String::from)
                    .collect()
            }

            async fn wait_until_seen(&self, line: &str) {
                let deadline = Instant::now() + WAIT;
                while !self.seen().iter().any(|l| l.starts_with(line)) {
                    assert!(
                        Instant::now() < deadline,
                        "上限内に `{line}` を書かない: {:?}",
                        self.seen()
                    );
                    tokio::time::sleep(POLL).await;
                }
            }

            async fn continue_with(&self, moves: &[&str]) {
                self.session
                    .continue_game(moves.iter().map(|m| m.to_string()).collect())
                    .await
                    .expect("裁定が通る");
            }

            async fn next_game(self) -> Game {
                let Game {
                    session,
                    pool,
                    recorded,
                    dir,
                    ..
                } = self;
                session.close(&pool).await;
                let session = GameSession::start(
                    &pool,
                    Arc::clone(&recorded) as Arc<dyn GameEventSink>,
                    engine_against_human(&dir.join("engine.sh"), false),
                )
                .await
                .expect("次の対局を始められる");
                Game {
                    session,
                    pool,
                    recorded,
                    events: Vec::new(),
                    dir,
                }
            }

            async fn close(self) {
                self.session.close(&self.pool).await;
                self.pool.registry().shutdown_all().await;
                let _ = std::fs::remove_dir_all(&self.dir);
            }
        }

        fn is_go(line: &str) -> bool {
            line == "go" || line.starts_with("go ")
        }

        #[tokio::test]
        async fn the_next_game_borrows_the_engine_of_the_closed_game() {
            let mut game = Game::start("game-reuse", &Answers::default(), false).await;
            game.wait_for_move(Side::Black).await;
            let first = game.pool.registry().ids().await;

            let mut game = game.next_game().await;
            game.wait_for_move(Side::Black).await;

            assert_eq!(
                game.pool.registry().ids().await,
                first,
                "別のプロセスを起こした"
            );
            let seen = game.seen();
            let count = |line: &str| seen.iter().filter(|l| *l == line).count();
            assert_eq!(count("usi"), 1, "{seen:?}");
            assert_eq!(count("isready"), 2, "{seen:?}");
            assert_eq!(count("usinewgame"), 2, "{seen:?}");
            game.close().await;
        }

        #[tokio::test]
        async fn an_engine_bestmove_becomes_the_move_and_waits_for_the_ruling() {
            let mut game = Game::start("game-engine-move", &Answers::default(), false).await;

            game.wait_for("手番側の読み筋", |e| {
                matches!(
                    e,
                    GameEvent::SearchInfo {
                        side: Side::Black,
                        ..
                    }
                )
            })
            .await;
            assert_eq!(game.wait_for_move(Side::Black).await, "7g7f");

            let snapshot = game.session.snapshot().await.expect("写しが取れる");
            assert!(
                matches!(
                    phase_of(&snapshot),
                    GamePhaseView::AwaitingRuling { last_mover: Side::Black, usi_move }
                        if usi_move == "7g7f"
                ),
                "裁定待ちで止まっていない: {:?}",
                phase_of(&snapshot)
            );
            let seen = game.seen();
            let position = seen
                .iter()
                .position(|l| l == &format!("position sfen {HIRATE}"))
                .unwrap_or_else(|| panic!("初期局面の `position` を書いていない: {seen:?}"));
            assert!(
                seen.get(position + 1).is_some_and(|l| is_go(l)),
                "`position` の直後に `go` を書いていない: {seen:?}"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn the_last_info_before_the_bestmove_is_not_held_back() {
            let answers = Answers {
                on_go: "echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'; echo 'info depth 2 multipv 1 score cp 20 pv 7g7f'; echo 'bestmove 7g7f'",
                ..Answers::default()
            };
            let mut game = Game::start("game-info-flush", &answers, false).await;
            let event = game
                .wait_for("2行目の読み筋", |e| {
                    matches!(
                        e,
                        GameEvent::SearchInfo { side: Side::Black, result, .. }
                            if result.candidates.first().and_then(|c| c.depth) == Some(2)
                    )
                })
                .await;
            assert!(matches!(event, GameEvent::SearchInfo { .. }));
            let infos = game
                .events
                .iter()
                .take_while(|e| !matches!(e, GameEvent::MoveDecided { .. }))
                .filter(|e| matches!(e, GameEvent::SearchInfo { .. }))
                .count();
            assert_eq!(infos, 2, "指し手より先に送っていない");
            game.close().await;
        }

        #[tokio::test]
        async fn a_missed_ponder_is_stopped_and_its_bestmove_is_not_taken() {
            let answers = Answers {
                on_go: r#"case "$pos" in
      *8c8d) echo 'bestmove 2g2f' ;;
      *) echo 'bestmove 7g7f ponder 3c3d' ;;
    esac"#,
                on_ponder: "echo 'info depth 1 multipv 1 score cp 5 pv 2g2f'",
                on_stop: "sleep 0.3; echo answered >> seen.log; echo 'bestmove 9i9h'",
                ..Answers::default()
            };
            let mut game = Game::start("game-ponder-miss", &answers, true).await;

            assert_eq!(game.wait_for_move(Side::Black).await, "7g7f");
            game.continue_with(&["7g7f"]).await;
            game.wait_until_seen("go ponder").await;

            game.session
                .submit_move(Side::White, "8c8d".to_string())
                .await
                .expect("人間の手を受ける");
            assert_eq!(game.wait_for_move(Side::White).await, "8c8d");
            game.continue_with(&["7g7f", "8c8d"]).await;

            assert_eq!(
                game.wait_for_move(Side::Black).await,
                "2g2f",
                "止めた先読みの `bestmove` を着手に採っている"
            );
            let seen = game.seen();
            let ponder = seen
                .iter()
                .position(|l| l.starts_with("go ponder"))
                .expect("先読みの `go ponder` を書いていない");
            let stop = seen
                .iter()
                .position(|l| l == "stop")
                .unwrap_or_else(|| panic!("外れた先読みを止めていない: {seen:?}"));
            let answered = seen
                .iter()
                .position(|l| l == "answered")
                .unwrap_or_else(|| panic!("台本が `stop` に答えていない: {seen:?}"));
            let restarted = seen
                .iter()
                .position(|l| l == &format!("position sfen {HIRATE} moves 7g7f 8c8d"))
                .unwrap_or_else(|| panic!("指された手の局面を書いていない: {seen:?}"));
            assert!(
                ponder < stop && stop < restarted,
                "外れた先読みを止める前に次の局面を書いている: {seen:?}"
            );
            assert!(
                answered < restarted,
                "`stop` の答えを待たずに次の局面を書いている: {seen:?}"
            );
            assert!(
                seen.get(restarted + 1).is_some_and(|l| is_go(l)),
                "外れた後に本番の `go` を出していない: {seen:?}"
            );
            assert!(
                !seen.iter().any(|l| l == "ponderhit"),
                "外れたのに `ponderhit` を書いている: {seen:?}"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn a_ponder_hit_sends_ponderhit_and_takes_that_bestmove() {
            let answers = Answers {
                on_ponder: "echo 'info depth 1 multipv 1 score cp 5 pv 2g2f'",
                on_ponderhit: "echo 'bestmove 2g2f'",
                ..Answers::default()
            };
            let mut game = Game::start("game-ponder-hit", &answers, true).await;

            assert_eq!(game.wait_for_move(Side::Black).await, "7g7f");
            game.continue_with(&["7g7f"]).await;
            game.wait_until_seen("go ponder").await;

            game.session
                .submit_move(Side::White, "3c3d".to_string())
                .await
                .expect("人間の手を受ける");
            assert_eq!(game.wait_for_move(Side::White).await, "3c3d");
            game.continue_with(&["7g7f", "3c3d"]).await;

            assert_eq!(
                game.wait_for_move(Side::Black).await,
                "2g2f",
                "当たった先読みの `bestmove` を着手に採っていない"
            );
            let seen = game.seen();
            let ponder = seen
                .iter()
                .position(|l| l.starts_with("go ponder"))
                .expect("先読みの `go ponder` を書いていない");
            assert!(
                seen.get(ponder + 1).is_some_and(|l| l == "ponderhit"),
                "当たった先読みの次に `ponderhit` を書いていない: {seen:?}"
            );
            assert!(
                !seen.iter().any(|l| l == "stop"),
                "当たった先読みを止めている: {seen:?}"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn an_engine_that_ignores_stop_loses_and_gets_no_gameover() {
            let answers = Answers {
                on_ponder: "echo 'info depth 1 multipv 1 score cp 5 pv 2g2f'",
                ..Answers::default()
            };
            let mut game = Game::start("game-stop-ignored", &answers, true).await;

            assert_eq!(game.wait_for_move(Side::Black).await, "7g7f");
            game.continue_with(&["7g7f"]).await;
            game.wait_until_seen("go ponder").await;
            game.session
                .submit_move(Side::White, "8c8d".to_string())
                .await
                .expect("人間の手を受ける");
            assert_eq!(game.wait_for_move(Side::White).await, "8c8d");
            let stopping_from = Instant::now();
            game.continue_with(&["7g7f", "8c8d"]).await;

            let result = game.wait_for_over().await;
            assert!(
                stopping_from.elapsed() >= SEARCH_STOP_GRACE,
                "止めの上限より前に終局している（{:?}）",
                stopping_from.elapsed()
            );
            assert_eq!(result.winner, Some(Side::White));
            assert!(matches!(result.reason, GameOverReason::EngineFailure));
            assert_eq!(
                result.detail.as_deref(),
                Some(Stall::NotStopping.detail()),
                "`stop` に応じなかったと言っていない"
            );
            tokio::time::sleep(QUIET).await;
            let seen = game.seen();
            assert!(seen.iter().any(|l| l == "stop"), "止めていない: {seen:?}");
            assert!(
                !seen.iter().any(|l| l.starts_with("gameover")),
                "探索中のエンジンへ `gameover` を書いている: {seen:?}"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn ending_the_game_during_a_search_that_ignores_stop_writes_no_gameover() {
            let answers = Answers {
                on_go: "echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'",
                ..Answers::default()
            };
            let mut game = Game::start("game-abort-searching", &answers, false).await;
            game.wait_for("手番側の読み筋", |e| {
                matches!(
                    e,
                    GameEvent::SearchInfo {
                        side: Side::Black,
                        ..
                    }
                )
            })
            .await;

            game.session.abort().await.expect("中断できる");
            let result = game.wait_for_over().await;
            assert!(matches!(result.reason, GameOverReason::Aborted));
            game.wait_until_seen("stop").await;

            tokio::time::sleep(SEARCH_STOP_GRACE + QUIET).await;
            let seen = game.seen();
            assert!(
                !seen.iter().any(|l| l.starts_with("gameover")),
                "探索中のエンジンへ `gameover` を書いている: {seen:?}"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn ending_the_game_during_a_search_writes_gameover_after_the_stop() {
            let answers = Answers {
                on_go: "echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'",
                on_stop: "sleep 0.3; echo answered >> seen.log; echo 'bestmove 7g7f'",
                ..Answers::default()
            };
            let mut game = Game::start("game-abort-answering", &answers, false).await;
            game.wait_for("手番側の読み筋", |e| {
                matches!(
                    e,
                    GameEvent::SearchInfo {
                        side: Side::Black,
                        ..
                    }
                )
            })
            .await;

            game.session.abort().await.expect("中断できる");
            game.wait_for_over().await;
            game.wait_until_seen("gameover").await;
            let seen = game.seen();
            let answered = seen
                .iter()
                .position(|l| l == "answered")
                .unwrap_or_else(|| panic!("台本が `stop` に答えていない: {seen:?}"));
            let gameover = seen
                .iter()
                .position(|l| l.starts_with("gameover"))
                .expect("上で待った");
            assert!(
                answered < gameover,
                "探索が止まる前に `gameover` を書いている: {seen:?}"
            );
            assert_eq!(
                seen[gameover], "gameover draw",
                "中断は引き分けとして伝える"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn an_engine_that_exits_while_searching_ends_the_game() {
            let answers = Answers {
                on_go: "echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'; exit 0",
                ..Answers::default()
            };
            let mut game = Game::start("game-exit-searching", &answers, false).await;
            let result = game.wait_for_over().await;
            assert_eq!(result.winner, Some(Side::White), "探索中: {result:?}");
            assert!(
                matches!(result.reason, GameOverReason::EngineFailure),
                "探索中: {result:?}"
            );
            game.close().await;

            let answers = Answers {
                on_ponder: "exit 0",
                ..Answers::default()
            };
            let mut game = Game::start("game-exit-pondering", &answers, true).await;
            assert_eq!(game.wait_for_move(Side::Black).await, "7g7f");
            game.continue_with(&["7g7f"]).await;
            let result = game.wait_for_over().await;
            assert_eq!(result.winner, Some(Side::White), "先読み中: {result:?}");
            assert!(
                matches!(result.reason, GameOverReason::EngineFailure),
                "先読み中: {result:?}"
            );
            game.close().await;
        }

        #[tokio::test]
        async fn an_idle_engine_gets_gameover_when_the_game_ends() {
            for (winner, expected) in [
                (Some(Side::Black), "gameover win"),
                (Some(Side::White), "gameover lose"),
                (None, "gameover draw"),
            ] {
                let answers = Answers {
                    on_go: "echo 'bestmove 7g7f'",
                    ..Answers::default()
                };
                let mut game = Game::start("game-gameover-idle", &answers, false).await;
                assert_eq!(game.wait_for_move(Side::Black).await, "7g7f");

                game.session
                    .end_by_rule(winner, Some("裁定".to_string()))
                    .await
                    .expect("裁定で終局できる");
                game.wait_for_over().await;
                game.wait_until_seen("gameover").await;
                let seen = game.seen();
                assert!(
                    seen.iter().any(|l| l == expected),
                    "勝者 {winner:?} で `{expected}` を書いていない: {seen:?}"
                );
                game.close().await;
            }
        }
    }
}
