//! 検討。検討で使用する1つのエンジンの起動と終了、終了条件がない探索、応答しないエンジンの扱い、対局が使用した
//! エンジンの代わりの起動を隠蔽する。
//!
//! 詰み探索との排他と、公開する関数の呼び出しの順序は、`search_turn` が決定する。

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use oxshogi_usi::{EngineEnd, GoParams};
use tokio::sync::{oneshot, watch};
use tokio_util::sync::CancellationToken;

use super::engines::{EngineSpec, Engines, ReadyEngine, Standby, UsedByGame};
use super::error::EngineError;
use super::events::{AnalysisEvent, AnalysisEvents};
use super::options::breaks_usi_line;
use super::process::{Diagnostics, Ending, Killer};
use super::search::{self, Progress, SearchEnd, SearchHandle, SearchRequests, StopRule};
use super::start_failure;
use super::usi::EndWatch;
use super::wire::{
    AnalysisResult, AnalysisUpdate, EngineAnswered, EngineExited, EngineUnresponsive, StartFailure,
    StartFailureKind, StartOutcome, StartRefusal, StartRefusalReason, StopOutcome,
    UnresponsiveReason,
};

const LOGT: &str = "obs_shogi::engine::analysis";

const STOP_RULE: StopRule = StopRule {
    grace: Duration::from_secs(3),
    limit: None,
};

/// 検討のエンジンの起動と終了のリクエストの番号。フロントエンドが、リクエストのたびに大きくする。処理済みの
/// 番号より小さい番号のリクエストは拒否する
pub type Request = u64;

/// 検討のエンジンと探索。どちらも同時に1つまでである。複製した値は、エンジンと探索を共有する
#[derive(Debug, Clone)]
pub struct Analysis {
    engines: Engines,
    events: AnalysisEvents,
    state: Arc<Mutex<State>>,
    is_starting: Arc<watch::Sender<bool>>,
    /// 起動の処理を1つずつ実行する。評価関数の読み込みを重ねないためである
    start_order: Arc<tokio::sync::Mutex<()>>,
}

#[derive(Debug, Default)]
struct State {
    latest: Request,
    /// 起動と終了のたびに大きくする番号。取り消された起動の結果を、使用しないために比較する
    generation: u64,
    starting: Option<CancellationToken>,
    held: Option<Held>,
}

/// 検討で使用するエンジン
#[derive(Debug)]
struct Held {
    /// プロセスごとに異なる番号
    process: u64,
    request: Request,
    spec: EngineSpec,
    outcome: StartOutcome,
    now: Now,
}

#[derive(Debug)]
enum Now {
    /// `Engines` で待機している。対局が使用する場合がある
    Waiting(Standby),
    /// 探索のタスクがエンジンを所有している
    Searching(Session),
    /// `stop` に `bestmove` を返していない。次の探索を開始しない。探索のタスクがエンジンを所有している
    Unanswered(Unanswered),
}

#[derive(Debug)]
struct Session {
    id: String,
    /// 停止を依頼した後は偽である。偽の場合は、途中経過と完了を発行しない
    is_open: bool,
    handle: SearchHandle,
    /// 探索が終了して、`Held::now` を変更した後に真になる
    ended: watch::Receiver<bool>,
}

#[derive(Debug)]
struct Unanswered {
    killer: Killer,
    output: Diagnostics,
    /// `bestmove` が返った、またはプロセスが終了した後に真になる
    answered: watch::Receiver<bool>,
}

/// `Analysis::begin_start` で登録した起動
#[derive(Debug)]
pub struct Start {
    generation: u64,
    cancel: CancellationToken,
    request: Request,
    spec: EngineSpec,
    from: StartFrom,
    registered: Registered,
}

/// 起動の登録。ドロップした時点で起動の結果を記録していない場合は、登録を削除して、起動を待つ処理を再開させる
#[derive(Debug)]
struct Registered {
    analysis: Analysis,
    generation: u64,
}

impl Drop for Registered {
    fn drop(&mut self) {
        let mut state = self.analysis.state();
        if state.generation == self.generation && state.starting.take().is_some() {
            self.analysis.is_starting.send_replace(false);
        }
    }
}

#[derive(Debug)]
enum StartFrom {
    /// 前のエンジンと設定が同じなので、起動の結果も同じである
    Same {
        engine: ReadyEngine,
        process: u64,
        outcome: StartOutcome,
    },
    Previous(Option<ReadyEngine>),
}

/// `Analysis::search` が探索を開始しなかった理由
#[derive(Debug)]
pub enum NotSearched {
    /// 対局がエンジンを使用したので、代わりのエンジンを起動している
    Replacing,
    Refused(StartRefusal),
}

/// 停止するセッションの判定の結果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionMatch {
    Running,
    /// セッションがない
    AlreadyGone,
    /// 別のセッションが実行中である
    Another,
}

impl Analysis {
    pub fn new(engines: Engines, events: AnalysisEvents) -> Self {
        Self {
            engines,
            events,
            state: Arc::default(),
            is_starting: Arc::new(watch::Sender::new(false)),
            start_order: Arc::default(),
        }
    }

    /// `request` が、処理済みの番号より小さいかどうかを返す。
    pub fn is_superseded(&self, request: Request) -> bool {
        request < self.state().latest
    }

    /// 起動の処理中かどうかを返す。
    pub fn is_starting(&self) -> bool {
        *self.is_starting.borrow()
    }

    /// 起動の処理が完了するまで待つ。起動の処理中ではない場合は、すぐに返る。
    pub async fn wait_started(&self) {
        let mut is_starting = self.is_starting.subscribe();
        let _ = is_starting.wait_for(|is_starting| !is_starting).await;
    }

    /// 起動の処理が完了したエンジン、または起動の処理中のエンジンがあるかどうかを返す。終了したプロセスを含む。
    pub fn has_engine(&self) -> bool {
        let state = self.state();
        state.held.is_some() || state.starting.is_some()
    }

    /// `spec` のエンジンの起動を登録して、前の起動を取り消す。探索を停止した後に呼び出す。戻り値は `finish_start` に
    /// 渡す。
    ///
    /// `request` が処理済みの番号より小さい場合は、何もしないで `None` を返す。
    pub async fn begin_start(&self, spec: EngineSpec, request: Request) -> Option<Start> {
        let cancel = CancellationToken::new();
        let (generation, previous) = self.take_over(request, Some(cancel.clone()))?;
        let registered = self.registered(generation);
        let mut from = StartFrom::Previous(None);
        if let Some(held) = previous {
            let is_same = held.spec == spec;
            if let Some(engine) = self.recover(held.now).await {
                from = if is_same && engine.usi().is_idle() {
                    StartFrom::Same {
                        engine,
                        process: held.process,
                        outcome: held.outcome,
                    }
                } else {
                    StartFrom::Previous(Some(engine))
                };
            }
        }
        Some(Start {
            generation,
            cancel,
            request,
            spec,
            from,
            registered,
        })
    }

    fn registered(&self, generation: u64) -> Registered {
        Registered {
            analysis: self.clone(),
            generation,
        }
    }

    /// `begin_start` で登録したエンジンを起動して、`usinewgame` まで完了した後に、起動の結果を返す。`readyok` を待つ
    /// 時間に上限はない。
    ///
    /// # エラー
    ///
    /// 起動の失敗を、`start_failure::describe` の種類で返す。待っている間に、次の `begin_start` または `end` が
    /// 呼び出された場合は `StartFailureKind::Cancelled` を返す。
    pub async fn finish_start(&self, start: Start) -> Result<StartOutcome, StartFailure> {
        let engine_path = start.spec.path.clone();
        let eval_path = start.spec.eval_path.clone();
        let started = self.run_start(start).await;
        match started {
            Ok(outcome) => Ok(outcome),
            Err(e) => {
                let failure = start_failure::describe(&e, &engine_path, eval_path.as_deref()).await;
                if failure.kind == StartFailureKind::Cancelled {
                    log::info!(target: LOGT, "start: cancelled: {}", failure.message);
                } else {
                    log::error!(target: LOGT, "start: {:?}: {}", failure.kind, failure.message);
                }
                Err(failure)
            }
        }
    }

    /// 検討のエンジンの使用を終了して、待機させる。`stop` に `bestmove` を返していないエンジンは、終了させる。起動の
    /// 処理中の場合は取り消す。探索を停止した後に呼び出す。
    ///
    /// `request` が処理済みの番号より小さい場合は、何もしない。
    pub async fn end(&self, request: Request) {
        let Some((_, previous)) = self.take_over(request, None) else {
            return;
        };
        if let Some(held) = previous {
            if let Some(engine) = self.recover(held.now).await {
                self.engines.put_idle(engine).await;
            }
        }
    }

    /// 探索を開始して、セッションの識別子を返す。前の探索を停止した後に呼び出す。
    ///
    /// # エラー
    ///
    /// エンジンがない場合は `StartRefusalReason::NoEngine`、エンジンが `stop` に応答していない場合と、書き込めない
    /// 場合は `StartRefusalReason::Unreachable`、その他の場合は `StartRefusalReason::Refused` を返す。
    pub async fn search(&self, position: &str) -> Result<String, NotSearched> {
        let id = format!("infinite_{}", uuid::Uuid::new_v4());
        let (handle, requests) = SearchHandle::new();
        let (ended, seen_end) = watch::channel(false);
        let session = Session {
            id: id.clone(),
            is_open: true,
            handle,
            ended: seen_end,
        };
        let (standby, process, generation) = self.open_session(session)?;
        let Some(engine) = self.engines.take_back(standby) else {
            self.replace(generation);
            return Err(NotSearched::Replacing);
        };
        let (started, seen_start) = oneshot::channel();
        let task = Task {
            analysis: self.clone(),
            process,
            session_id: id.clone(),
            ended,
        };
        tokio::spawn(task.run(engine, position.to_string(), requests, started));
        match seen_start.await {
            Ok(Ok(())) => Ok(id),
            Ok(Err(error)) => Err(NotSearched::Refused(refusal(&error))),
            Err(_) => Err(NotSearched::Refused(StartRefusal::new(
                StartRefusalReason::Refused,
                "the search task ended before the search started",
            ))),
        }
    }

    /// `session_id` が実行中のセッションであるかどうかを返す。
    pub fn session_match(&self, session_id: &str) -> SessionMatch {
        match self.state().held.as_ref().map(|held| &held.now) {
            Some(Now::Searching(session)) if session.id == session_id => SessionMatch::Running,
            Some(Now::Searching(_)) => SessionMatch::Another,
            Some(Now::Waiting(_) | Now::Unanswered(_)) | None => SessionMatch::AlreadyGone,
        }
    }

    /// 探索を停止して、`bestmove` を待つ。探索していない場合と、エンジンが終了した場合は `StopOutcome::Stopped` を
    /// 返す。
    ///
    /// 上限の時間までに `bestmove` が返らない場合と、前の停止から返っていない場合は、`StopOutcome::Unanswered` を
    /// 返して、`AnalysisEvent::EngineUnresponsive` を発行する。その後に `bestmove` が返った時点で、
    /// `AnalysisEvent::EngineAnswered` を発行する。
    pub async fn stop(&self) -> StopOutcome {
        let ended = {
            let mut state = self.state();
            match state.held.as_mut().map(|held| &mut held.now) {
                Some(Now::Searching(session)) => {
                    session.is_open = false;
                    session.handle.stop();
                    Some(session.ended.clone())
                }
                Some(Now::Waiting(_) | Now::Unanswered(_)) | None => None,
            }
        };
        if let Some(mut ended) = ended {
            let _ = ended.wait_for(|ended| *ended).await;
        }
        let (request, output, mut answered) = {
            let state = self.state();
            let Some(Held {
                request,
                now: Now::Unanswered(unanswered),
                ..
            }) = &state.held
            else {
                return StopOutcome::Stopped;
            };
            (
                *request,
                unanswered.output.clone(),
                unanswered.answered.clone(),
            )
        };
        self.events
            .emit(AnalysisEvent::EngineUnresponsive(EngineUnresponsive {
                request,
                reason: UnresponsiveReason::NoAnswer,
                last_output: output.recent_output(),
            }));
        let events = self.events.clone();
        tokio::spawn(async move {
            let _ = answered.wait_for(|answered| *answered).await;
            events.emit(AnalysisEvent::EngineAnswered(EngineAnswered { request }));
        });
        StopOutcome::Unanswered
    }

    /// 起動または終了を登録して、前の起動を取り消す。戻り値は、新しい番号と、前のエンジンである。
    fn take_over(
        &self,
        request: Request,
        starting: Option<CancellationToken>,
    ) -> Option<(u64, Option<Held>)> {
        let mut state = self.state();
        if request < state.latest {
            return None;
        }
        state.latest = request;
        state.generation += 1;
        let is_starting = starting.is_some();
        if let Some(previous) = std::mem::replace(&mut state.starting, starting) {
            previous.cancel();
        }
        let taken = (state.generation, state.held.take());
        self.is_starting.send_replace(is_starting);
        Some(taken)
    }

    /// 使用を終了したエンジンを返す。対局が使用した場合と、応答しないので終了させた場合は `None` を返す。
    async fn recover(&self, now: Now) -> Option<ReadyEngine> {
        match now {
            Now::Waiting(standby) => self.engines.take_back(standby),
            Now::Unanswered(unanswered) => {
                unanswered.killer.end(Ending::Kill).await;
                None
            }
            // 探索のタスクが、終了した時点で待機させる。
            Now::Searching(session) => {
                session.handle.stop();
                None
            }
        }
    }

    async fn run_start(&self, start: Start) -> Result<StartOutcome, EngineError> {
        let Start {
            generation,
            cancel,
            request,
            spec,
            from,
            registered: _registered,
        } = start;
        let (engine, process, outcome) = match from {
            StartFrom::Same {
                engine,
                process,
                outcome,
            } => (engine, process, outcome),
            StartFrom::Previous(previous) => {
                let _order = self.start_order.lock().await;
                let ready = self.engines.ready(&spec, previous, None, &cancel).await;
                let engine = match ready {
                    Ok(engine) => engine,
                    Err(e) => {
                        self.finish(generation, None);
                        return Err(e);
                    }
                };
                let outcome = StartOutcome {
                    info: engine.info().clone(),
                    warnings: engine.warnings().to_vec(),
                };
                (engine, generation, outcome)
            }
        };
        let end_watch = engine.usi().end_watch();
        let (standby, used) = self.engines.put_for_analysis(engine);
        let held = Held {
            process,
            request,
            spec,
            outcome: outcome.clone(),
            now: Now::Waiting(standby),
        };
        if let Some(unused) = self.finish(generation, Some(held)) {
            if let Some(engine) = self.recover(unused.now).await {
                engine.end(Ending::Quit).await;
            }
            return Err(EngineError::Cancelled(
                "the engine start was cancelled".to_string(),
            ));
        }
        self.watch_used(generation, used);
        self.watch_end(process, request, end_watch);
        Ok(outcome)
    }

    /// 起動の完了を記録する。取り消された起動の場合は、記録しないで `held` を返す。
    fn finish(&self, generation: u64, held: Option<Held>) -> Option<Held> {
        let mut state = self.state();
        if state.generation != generation {
            return held;
        }
        state.starting = None;
        state.held = held;
        self.is_starting.send_replace(false);
        None
    }

    fn watch_used(&self, generation: u64, used: UsedByGame) {
        let analysis = self.clone();
        tokio::spawn(async move {
            if used.wait().await {
                analysis.replace(generation);
            }
        });
    }

    /// 対局が使用したエンジンの代わりを、同じ設定で起動する。`generation` の後に起動または終了している場合は、何も
    /// しない。
    fn replace(&self, generation: u64) {
        let cancel = CancellationToken::new();
        let start = {
            let mut state = self.state();
            if state.generation != generation {
                return;
            }
            let Some(held) = state.held.take() else {
                return;
            };
            state.generation += 1;
            state.starting = Some(cancel.clone());
            self.is_starting.send_replace(true);
            Start {
                generation: state.generation,
                cancel,
                request: held.request,
                spec: held.spec,
                from: StartFrom::Previous(None),
                registered: self.registered(state.generation),
            }
        };
        let request = start.request;
        log::info!(target: LOGT, "replace: a game took the engine; starting another");
        let analysis = self.clone();
        tokio::spawn(async move {
            match analysis.run_start(start).await {
                Ok(_) => log::info!(target: LOGT, "replace: ok request={request}"),
                Err(EngineError::Cancelled(_)) => {
                    log::info!(target: LOGT, "replace: cancelled by a newer request");
                }
                Err(e) => {
                    log::error!(target: LOGT, "replace: could not start another engine: {e}");
                    analysis
                        .events
                        .emit(AnalysisEvent::EngineExited(EngineExited {
                            request,
                            last_output: None,
                        }));
                }
            }
        });
    }

    /// エンジンがアプリの指示なしで終了した場合に、イベントを発行する。
    fn watch_end(&self, process: u64, request: Request, mut watch: EndWatch) {
        let analysis = self.clone();
        tokio::spawn(async move {
            let end = watch.wait().await;
            let is_held = {
                let state = analysis.state();
                state
                    .held
                    .as_ref()
                    .is_some_and(|held| held.process == process)
            };
            if !is_held || end == EngineEnd::Requested {
                return;
            }
            log::warn!(target: LOGT, "the engine ended: {end:?} request={request}");
            let last_output = watch.final_output().await;
            analysis.events.emit(match end {
                EngineEnd::Stalled => AnalysisEvent::EngineUnresponsive(EngineUnresponsive {
                    request,
                    reason: UnresponsiveReason::Unwritable,
                    last_output,
                }),
                EngineEnd::Exited | EngineEnd::Requested => {
                    AnalysisEvent::EngineExited(EngineExited {
                        request,
                        last_output,
                    })
                }
            });
        });
    }

    fn open_session(&self, session: Session) -> Result<(Standby, u64, u64), NotSearched> {
        let mut state = self.state();
        let generation = state.generation;
        let is_replacing = state.starting.is_some();
        let Some(held) = state.held.as_mut() else {
            return Err(if is_replacing {
                NotSearched::Replacing
            } else {
                NotSearched::Refused(no_engine())
            });
        };
        match std::mem::replace(&mut held.now, Now::Searching(session)) {
            Now::Waiting(standby) => Ok((standby, held.process, generation)),
            Now::Unanswered(unanswered) => {
                held.now = Now::Unanswered(unanswered);
                Err(NotSearched::Refused(not_answered()))
            }
            Now::Searching(running) => {
                held.now = Now::Searching(running);
                Err(NotSearched::Refused(StartRefusal::new(
                    StartRefusalReason::Refused,
                    "Analysis already running",
                )))
            }
        }
    }

    /// 探索が終了したエンジンの状態を変更する。`process` を検討で使用していない場合は、変更しないで `now` を返す。
    fn set_now(&self, process: u64, now: Now) -> Option<Now> {
        let mut state = self.state();
        match state.held.as_mut().filter(|held| held.process == process) {
            Some(held) => {
                held.now = now;
                None
            }
            None => Some(now),
        }
    }

    /// 探索が終了したエンジンを待機させる。
    async fn wait_for_next(&self, process: u64, engine: ReadyEngine) {
        let generation = self.state().generation;
        let (standby, used) = self.engines.put_for_analysis(engine);
        match self.set_now(process, Now::Waiting(standby)) {
            None => self.watch_used(generation, used),
            Some(unused) => {
                if let Some(engine) = self.recover(unused).await {
                    self.engines.put_idle(engine).await;
                }
            }
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// `position` が、コマンドを分割する文字を含まないことを確認する。
///
/// # エラー
///
/// 含む場合に `StartRefusalReason::Refused` を返す。
pub fn check_position(position: &str) -> Result<(), StartRefusal> {
    if !breaks_usi_line(position) {
        return Ok(());
    }
    let why = EngineError::communication("position string contains forbidden control character");
    Err(StartRefusal::new(
        StartRefusalReason::Refused,
        format!("Position setting failed: {why}"),
    ))
}

/// 検討のエンジンがないことによる拒否を返す。
pub fn no_engine() -> StartRefusal {
    StartRefusal::new(
        StartRefusalReason::NoEngine,
        "the analysis engine is not running",
    )
}

/// 検討のエンジンが `stop` に応答していないことによる拒否を返す。
pub fn not_answered() -> StartRefusal {
    StartRefusal::new(
        StartRefusalReason::Unreachable,
        "the engine has not answered stop yet",
    )
}

/// 処理済みの番号より小さい番号のリクエストの失敗を返す。
pub async fn superseded() -> StartFailure {
    let error = EngineError::Cancelled("a newer request was already received".to_string());
    start_failure::describe(&error, "", None).await
}

fn refusal(error: &EngineError) -> StartRefusal {
    log::error!(target: LOGT, "search: could not start: {error}");
    let reason = match error {
        EngineError::CommunicationFailed(_) | EngineError::Timeout(_) => {
            StartRefusalReason::Unreachable
        }
        EngineError::StartupFailed(_)
        | EngineError::InvalidState(_)
        | EngineError::Cancelled(_) => StartRefusalReason::Refused,
    };
    StartRefusal::new(
        reason,
        format!("Failed to start infinite analysis: {error}"),
    )
}

/// 1回の探索を、開始から終了まで実行するタスク
struct Task {
    analysis: Analysis,
    process: u64,
    session_id: String,
    ended: watch::Sender<bool>,
}

impl Task {
    async fn run(
        self,
        engine: ReadyEngine,
        position: String,
        requests: SearchRequests,
        started: oneshot::Sender<Result<(), EngineError>>,
    ) {
        let go = GoParams {
            infinite: true,
            ..GoParams::default()
        };
        let running = match search::start(engine, &position, go, requests).await {
            Ok(running) => running,
            Err(refused) => {
                let search::NotStarted { engine, error } = *refused;
                self.analysis.wait_for_next(self.process, engine).await;
                self.ended.send_replace(true);
                let _ = started.send(Err(error));
                return;
            }
        };
        let _ = started.send(Ok(()));
        let finishing = running.finish(STOP_RULE, |progress| {
            if let Progress::Result(result) = progress {
                if self.is_open() {
                    self.emit(AnalysisEvent::Update, result.clone());
                }
            }
        });
        let finished = finishing.await;
        if let SearchEnd::Unanswered(late) = finished.end {
            let (answered, seen_answer) = watch::channel(false);
            let unanswered = Now::Unanswered(Unanswered {
                killer: finished.engine.killer(),
                output: finished.engine.usi().diagnostics(),
                answered: seen_answer,
            });
            let unused = self.analysis.set_now(self.process, unanswered);
            log::debug!(target: LOGT, "unanswered: held={}", unused.is_none());
            self.ended.send_replace(true);
            late.wait().await;
            let engine = finished.engine;
            self.analysis.wait_for_next(self.process, engine).await;
            answered.send_replace(true);
            return;
        }
        let is_complete = matches!(finished.end, SearchEnd::BestMove(_)) && self.is_open();
        self.analysis
            .wait_for_next(self.process, finished.engine)
            .await;
        self.ended.send_replace(true);
        if is_complete {
            self.emit(AnalysisEvent::Complete, finished.result);
        }
    }

    fn is_open(&self) -> bool {
        let state = self.analysis.state();
        matches!(
            state.held.as_ref().map(|held| &held.now),
            Some(Now::Searching(session)) if session.is_open && session.id == self.session_id
        )
    }

    fn emit(&self, event: impl FnOnce(AnalysisUpdate) -> AnalysisEvent, result: AnalysisResult) {
        self.analysis.events.emit(event(AnalysisUpdate {
            session_id: self.session_id.clone(),
            result,
        }));
    }
}
