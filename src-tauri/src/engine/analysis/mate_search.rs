//! 詰み探索（`go mate`）の開始と停止、結論の判定、詰将棋エンジンのプロセスの管理。エンジンごとの応答の違いを
//! 隠蔽する。

use std::sync::Arc;
use std::time::Duration;

use oxshogi_usi::{Checkmate, GoParams, InfoField, MateLimit, Score, ScoreValue};
use tokio::sync::{watch, Mutex, RwLock};
use tokio_util::sync::CancellationToken;

use super::events::{AnalysisEvent, AnalysisEventSink};
use super::start;
use crate::engine::candidates::{apply_info_params, extract_rank, UpdatePacer, UPDATE_INTERVAL};
use crate::engine::logging::shown;
use crate::engine::pool::{keeps_heavy_values, Applied, EnginePool, Origin, Parked, Role};
use crate::engine::protocol::search::{MateAnswer, Search, SearchLine, StopAnswer, StopReply};
use crate::engine::registry::{EngineId, EngineProcess, EngineRegistry};
use crate::engine::start_failure;
use crate::engine::start_input::{StartInput, EVAL_STAT_TIMEOUT};
use crate::engine::types::*;

const LOGT: &str = "obs_shogi::engine::analysis::mate_search";

const STOP_GRACE: Duration = Duration::from_secs(3);

const LIMIT_GRACE: Duration = Duration::from_secs(5);

const IDLE_LIMIT: Duration = Duration::from_secs(60);

const MAX_LOGGED: usize = 256;

struct Engine {
    id: EngineId,
    process: Arc<EngineProcess>,
    origin: Origin,
    applied: Applied,
}

impl Engine {
    fn from_parked(parked: Parked) -> Self {
        Self {
            id: parked.process.id.clone(),
            process: parked.process,
            origin: parked.origin,
            applied: parked.applied,
        }
    }

    fn into_parked(self) -> Parked {
        Parked {
            process: self.process,
            origin: self.origin,
            role: Role::Mate,
            applied: self.applied,
            after_game: false,
        }
    }
}

struct Running {
    session_id: String,
    stop: CancellationToken,
    finished: watch::Receiver<bool>,
}

async fn end(running: Option<(CancellationToken, watch::Receiver<bool>)>) {
    if let Some((stop, mut finished)) = running {
        stop.cancel();
        let _ = finished.wait_for(|done| *done).await;
    }
}

#[derive(Default)]
struct Inner {
    engine: Option<Engine>,
    running: Option<Running>,
    starting: Option<CancellationToken>,
    epoch: u64,
    finished_runs: u64,
}

/// 詰み探索の開始のリクエスト。`MateSearcher::reserve` が返す
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reservation(u64);

impl Inner {
    fn supersede(&mut self) -> u64 {
        if let Some(starting) = self.starting.take() {
            starting.cancel();
        }
        self.epoch += 1;
        self.epoch
    }

    fn running(&self) -> Option<(CancellationToken, watch::Receiver<bool>)> {
        self.running
            .as_ref()
            .map(|r| (r.stop.clone(), r.finished.clone()))
    }
}

/// 詰み探索と、詰将棋エンジン。探索は同時に1つまでである
pub struct MateSearcher {
    registry: Arc<EngineRegistry>,
    pool: Arc<EnginePool>,
    events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
    inner: Arc<Mutex<Inner>>,
    turn: Mutex<()>,
    idle_limit: Duration,
}

impl MateSearcher {
    pub fn new(
        registry: Arc<EngineRegistry>,
        pool: Arc<EnginePool>,
        events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
    ) -> Self {
        Self::with_idle_limit(registry, pool, events, IDLE_LIMIT)
    }

    fn with_idle_limit(
        registry: Arc<EngineRegistry>,
        pool: Arc<EnginePool>,
        events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
        idle_limit: Duration,
    ) -> Self {
        Self {
            registry,
            pool,
            events,
            inner: Arc::new(Mutex::new(Inner::default())),
            turn: Mutex::new(()),
            idle_limit,
        }
    }

    /// 開始のリクエストを登録して、実行中の開始の処理を取り消す。戻り値は `start` に渡す。
    pub async fn reserve(&self) -> Reservation {
        Reservation(self.inner.lock().await.supersede())
    }

    /// 詰み探索を開始して、探索の識別子を返す。`position` は SFEN で、`moves` と指し手を続けてよい。`limit` の `None`
    /// は、上限がないことを示す。
    ///
    /// 実行中の詰み探索は停止する。途中経過と結論は、`AnalysisEventSink` に送る。
    ///
    /// # エラー
    ///
    /// `reserve` の後に、`stop` または次の `reserve` が呼び出された場合は `MateStartFailure::Superseded`、エンジンを
    /// 起動できない場合は `MateStartFailure::EngineFailed`、探索を開始できない場合は `MateStartFailure::Refused` を返す。
    pub async fn start(
        &self,
        reservation: Reservation,
        engine_path: &str,
        input: &StartInput,
        position: String,
        limit: Option<Duration>,
    ) -> Result<String, MateStartFailure> {
        self.end_running_for(reservation).await?;
        let _turn = self.turn.lock().await;
        self.end_running_for(reservation).await?;

        let cancel = CancellationToken::new();
        {
            let mut inner = self.inner.lock().await;
            if inner.epoch != reservation.0 {
                return Err(MateStartFailure::Superseded);
            }
            inner.starting = Some(cancel.clone());
        }
        let outcome = self
            .start_with(engine_path, input, position, limit, &cancel)
            .await;
        let mut inner = self.inner.lock().await;
        if !cancel.is_cancelled() {
            inner.starting = None;
        }
        outcome
    }

    async fn end_running_for(&self, reservation: Reservation) -> Result<(), MateStartFailure> {
        let running = {
            let inner = self.inner.lock().await;
            if inner.epoch != reservation.0 {
                return Err(MateStartFailure::Superseded);
            }
            inner.running()
        };
        end(running).await;
        Ok(())
    }

    async fn start_with(
        &self,
        engine_path: &str,
        input: &StartInput,
        position: String,
        limit: Option<Duration>,
        cancel: &CancellationToken,
    ) -> Result<String, MateStartFailure> {
        let id = self.ensure_engine(engine_path, input, cancel).await?;
        let mut inner = self.inner.lock().await;
        if cancel.is_cancelled() {
            return Err(MateStartFailure::Superseded);
        }
        let Some(process) = self.registry.get(&id).await else {
            inner.engine = None;
            return Err(MateStartFailure::Refused {
                message: "the engine left the registry before the search".to_string(),
            });
        };
        let mate = limit.map_or(MateLimit::Infinite, MateLimit::Time);
        let search = process
            .protocol()
            .search(
                position,
                GoParams {
                    mate: Some(mate),
                    ..GoParams::default()
                },
            )
            .await;
        let search = match search {
            Ok(search) => search,
            Err(e) => {
                let message = shown(&e.to_string(), MAX_LOGGED);
                log::error!(target: LOGT, "start: search refused: {message}");
                inner.engine = None;
                drop(inner);
                self.registry.kill(&id).await;
                return Err(MateStartFailure::Refused { message });
            }
        };
        let session_id = format!("mate_{}", uuid::Uuid::new_v4());
        let stop = CancellationToken::new();
        let (finished_tx, finished) = watch::channel(false);
        inner.running = Some(Running {
            session_id: session_id.clone(),
            stop: stop.clone(),
            finished,
        });
        let run = Run {
            session_id: session_id.clone(),
            engine_id: id,
            events: Arc::clone(&self.events),
            inner: Arc::clone(&self.inner),
            registry: Arc::clone(&self.registry),
            idle_limit: self.idle_limit,
        };
        tokio::spawn(async move {
            run.run(search, stop, limit).await;
            let _ = finished_tx.send(true);
        });
        log::info!(target: LOGT, "start: {session_id} limit={limit:?}");
        Ok(session_id)
    }

    /// 実行中の探索と、開始の処理を停止して、結論のイベントを送るまで待つ。どちらもない場合は、何もしない。
    pub async fn stop(&self) {
        let running = {
            let mut inner = self.inner.lock().await;
            inner.supersede();
            inner.running()
        };
        end(running).await;
    }

    async fn ensure_engine(
        &self,
        engine_path: &str,
        input: &StartInput,
        cancel: &CancellationToken,
    ) -> Result<EngineId, MateStartFailure> {
        let origin = Origin::read(
            engine_path,
            None,
            input.eval_path.as_deref(),
            input.book.as_ref(),
            EVAL_STAT_TIMEOUT,
        )
        .await;
        let held = {
            let mut inner = self.inner.lock().await;
            if cancel.is_cancelled() {
                return Err(MateStartFailure::Superseded);
            }
            inner.engine.take()
        };
        let fits = |parked: &Parked| {
            let bound = start::bind_for(
                &parked.process.info.options,
                input,
                origin.eval_target(),
                parked.applied.book_path_support,
            );
            keeps_heavy_values(parked, &bound.options)
        };
        let mut reusable = None;
        if let Some(engine) = held {
            let parked = engine.into_parked();
            if parked.origin == origin && fits(&parked) && self.is_alive(&parked.process.id).await {
                reusable = Some(parked);
            } else {
                self.pool.park(parked).await;
            }
        }
        if reusable.is_none() {
            reusable = self.pool.take(Role::Mate, &origin, fits).await;
        }
        if let Some(parked) = reusable {
            let bound = start::bind_for(
                &parked.process.info.options,
                input,
                origin.eval_target(),
                parked.applied.book_path_support,
            );
            let warnings = bound.warnings.len() + parked.applied.load_warnings.len();
            if warnings > 0 {
                log::info!(target: LOGT, "start: {warnings} warning(s)");
            }
            let options = bound.options;
            match self
                .pool
                .refit(parked, Role::Mate, options, None, cancel)
                .await
            {
                Ok(parked) => return self.hold(Engine::from_parked(parked), cancel).await,
                Err(_) if cancel.is_cancelled() => return Err(MateStartFailure::Superseded),
                Err(e) => {
                    log::warn!(target: LOGT, "start: could not reuse the engine; starting another: {e}");
                }
            }
        }
        match start::start(&self.registry, engine_path, input, cancel).await {
            Ok(started) => {
                if !started.warnings.is_empty() {
                    log::info!(target: LOGT, "start: {} warning(s)", started.warnings.len());
                }
                let engine = Engine {
                    id: started.process.id.clone(),
                    process: started.process,
                    origin,
                    applied: started.applied,
                };
                self.hold(engine, cancel).await
            }
            Err(_) if cancel.is_cancelled() => Err(MateStartFailure::Superseded),
            Err(e) => {
                let failure =
                    start_failure::describe(&e, engine_path, input.eval_path.as_deref()).await;
                log::error!(target: LOGT, "start: engine failed: {:?}", failure.kind);
                Err(MateStartFailure::EngineFailed { failure })
            }
        }
    }

    async fn hold(
        &self,
        engine: Engine,
        cancel: &CancellationToken,
    ) -> Result<EngineId, MateStartFailure> {
        let id = engine.id.clone();
        let mut inner = self.inner.lock().await;
        if cancel.is_cancelled() {
            drop(inner);
            self.pool.park(engine.into_parked()).await;
            return Err(MateStartFailure::Superseded);
        }
        inner.engine = Some(engine);
        Ok(id)
    }

    async fn is_alive(&self, id: &EngineId) -> bool {
        match self.registry.get(id).await {
            Some(process) => process.protocol().end_watch().ended().is_none(),
            None => false,
        }
    }
}

struct Run {
    session_id: String,
    engine_id: EngineId,
    events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
    inner: Arc<Mutex<Inner>>,
    registry: Arc<EngineRegistry>,
    idle_limit: Duration,
}

impl Run {
    async fn emit(&self, event: AnalysisEvent) {
        let sink = Arc::clone(&*self.events.read().await);
        sink.emit(event);
    }

    async fn emit_update(&self, result: &AnalysisResult) {
        self.emit(AnalysisEvent::MateUpdate(MateSearchUpdate {
            session_id: self.session_id.clone(),
            result: result.clone(),
        }))
        .await;
    }

    async fn run(&self, mut search: Search, stop: CancellationToken, limit: Option<Duration>) {
        let mut result = AnalysisResult::default();
        let mut win = None;
        let deadline = limit.map(|limit| tokio::time::Instant::now() + limit + LIMIT_GRACE);
        let mut pacer = UpdatePacer::new(UPDATE_INTERVAL);
        let conclusion = loop {
            let line = tokio::select! {
                biased;
                _ = stop.cancelled() => {
                    break match search.stop(STOP_GRACE).await {
                        StopAnswer::Answered(_) => MateConclusion::Cancelled,
                        StopAnswer::Unanswered(_) => MateConclusion::StopUnanswered,
                        StopAnswer::Unreachable(_) => MateConclusion::EngineExited,
                    };
                }
                () = pacer.held_due() => {
                    pacer.flushed();
                    self.emit_update(&result).await;
                    continue;
                }
                line = search.next_line() => line,
                _ = until(deadline) => {
                    log::warn!(target: LOGT, "{}: the engine ran past the limit; stopping it", self.session_id);
                    break conclusion_at_limit(search.stop(STOP_GRACE).await, win);
                }
            };
            match line {
                Ok(Some(SearchLine::Info(params))) => {
                    note_win(&params, &mut win);
                    if apply_info_params(&params, &mut result) && pacer.offer() {
                        self.emit_update(&result).await;
                    }
                }
                Ok(Some(SearchLine::Checkmate(answer))) => break conclusion_of(answer),
                Ok(Some(SearchLine::BestMove(_))) => break conclusion_of_bestmove(win),
                Ok(None) | Err(_) => break MateConclusion::EngineExited,
            }
        };
        self.finish(conclusion, result).await;
    }

    async fn finish(&self, conclusion: MateConclusion, result: AnalysisResult) {
        log::info!(target: LOGT, "finish: {} {conclusion:?}", self.session_id);
        if matches!(
            conclusion,
            MateConclusion::EngineExited | MateConclusion::StopUnanswered
        ) {
            {
                let mut inner = self.inner.lock().await;
                if inner
                    .engine
                    .as_ref()
                    .is_some_and(|e| e.id == self.engine_id)
                {
                    inner.engine = None;
                }
            }
            self.registry.kill(&self.engine_id).await;
        }
        self.emit(AnalysisEvent::MateFinished(MateSearchFinished {
            session_id: self.session_id.clone(),
            conclusion,
            result,
        }))
        .await;
        let mut inner = self.inner.lock().await;
        if inner
            .running
            .as_ref()
            .is_some_and(|r| r.session_id == self.session_id)
        {
            inner.running = None;
        }
        inner.finished_runs += 1;
        let idle = Idle {
            inner: Arc::clone(&self.inner),
            registry: Arc::clone(&self.registry),
            events: Arc::clone(&self.events),
            engine_id: self.engine_id.clone(),
            finished_runs: inner.finished_runs,
        };
        drop(inner);
        let limit = self.idle_limit;
        tokio::spawn(async move { idle.end_after(limit).await });
    }
}

struct Idle {
    inner: Arc<Mutex<Inner>>,
    registry: Arc<EngineRegistry>,
    events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
    engine_id: EngineId,
    finished_runs: u64,
}

impl Idle {
    async fn end_after(self, limit: Duration) {
        tokio::time::sleep(limit).await;
        {
            let mut inner = self.inner.lock().await;
            let unused = inner.finished_runs == self.finished_runs
                && inner.running.is_none()
                && inner.starting.is_none()
                && inner
                    .engine
                    .as_ref()
                    .is_some_and(|e| e.id == self.engine_id);
            if !unused {
                return;
            }
            inner.engine = None;
        }
        log::info!(target: LOGT, "idle: ending the engine unused for {limit:?}");
        let sink = Arc::clone(&*self.events.read().await);
        sink.emit(AnalysisEvent::MateEngineEnded);
        self.registry.shutdown(&self.engine_id).await;
    }
}

async fn until(deadline: Option<tokio::time::Instant>) {
    match deadline {
        Some(at) => tokio::time::sleep_until(at).await,
        None => std::future::pending().await,
    }
}

fn conclusion_at_limit(stopped: StopAnswer, win: Option<Win>) -> MateConclusion {
    match stopped {
        StopAnswer::Answered(StopReply::BestMove) => conclusion_of_bestmove(win),
        StopAnswer::Answered(StopReply::Checkmate(answer)) => conclusion_of(answer),
        StopAnswer::Answered(StopReply::AlreadyAnswered) => MateConclusion::Timeout,
        StopAnswer::Unanswered(_) => MateConclusion::StopUnanswered,
        StopAnswer::Unreachable(_) => MateConclusion::EngineExited,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Win {
    plies: u32,
    moves: Vec<String>,
}

fn note_win(params: &[InfoField], win: &mut Option<Win>) {
    if extract_rank(params) != 1 {
        return;
    }
    let Some(score) = params.iter().find_map(|p| match p {
        InfoField::Score(score) => Some(score),
        _ => None,
    }) else {
        return;
    };
    *win = match score {
        Score {
            value: ScoreValue::Mate(plies),
            bound: None,
        } => u32::try_from(*plies).ok().filter(|&plies| plies > 0),
        _ => None,
    }
    .map(|plies| Win {
        plies,
        moves: params
            .iter()
            .find_map(|p| match p {
                InfoField::Pv(moves) => Some(moves.clone()),
                _ => None,
            })
            .unwrap_or_default(),
    });
}

fn conclusion_of_bestmove(win: Option<Win>) -> MateConclusion {
    match win {
        Some(Win { plies, moves }) => MateConclusion::WinFound { plies, moves },
        None => MateConclusion::NotSupported,
    }
}

fn conclusion_of(answer: MateAnswer) -> MateConclusion {
    match answer {
        MateAnswer::Answer(Checkmate::Mate(moves)) => MateConclusion::Mate { moves },
        MateAnswer::Answer(Checkmate::NoMate) => MateConclusion::NoMate,
        MateAnswer::Answer(Checkmate::Timeout) => MateConclusion::Timeout,
        MateAnswer::Answer(Checkmate::NotImplemented) => MateConclusion::NotSupported,
        MateAnswer::Unreadable(line) => {
            log::warn!(target: LOGT, "unreadable checkmate line: {}", shown(&line, MAX_LOGGED));
            MateConclusion::Unreadable
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::engine::protocol::machine::HIRATE;
    use crate::engine::registry::script::place_script;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex as StdMutex;

    #[derive(Default)]
    struct Recorded(StdMutex<Vec<AnalysisEvent>>);

    impl AnalysisEventSink for Recorded {
        fn emit(&self, event: AnalysisEvent) {
            self.0.lock().expect("記録").push(event);
        }
    }

    impl Recorded {
        fn finished(&self) -> Vec<MateSearchFinished> {
            self.0
                .lock()
                .expect("記録")
                .iter()
                .filter_map(|e| match e {
                    AnalysisEvent::MateFinished(f) => Some(f.clone()),
                    _ => None,
                })
                .collect()
        }

        fn updates(&self) -> usize {
            self.0
                .lock()
                .expect("記録")
                .iter()
                .filter(|e| matches!(e, AnalysisEvent::MateUpdate(_)))
                .count()
        }
    }

    struct Setup {
        searcher: MateSearcher,
        recorded: Arc<Recorded>,
        registry: Arc<EngineRegistry>,
        engine: String,
        dir: PathBuf,
    }

    fn script(on_go: &str, on_stop: &str) -> String {
        script_with(on_go, on_stop, "echo readyok")
    }

    fn script_with(on_go: &str, on_stop: &str, on_isready: &str) -> String {
        format!(
            r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Mate\nusiok\n' ;;
    isready) {on_isready} ;;
    "go mate"*) {on_go} ;;
    stop) {on_stop} ;;
    quit) exit 0 ;;
  esac
done"#
        )
    }

    async fn setup(name: &str, body: &str) -> Setup {
        setup_with_idle_limit(name, body, IDLE_LIMIT).await
    }

    async fn setup_with_idle_limit(name: &str, body: &str, idle_limit: Duration) -> Setup {
        let dir = test_support::dir::temp_dir(name);
        let path = place_script(&dir, "engine.sh", body).await;
        let registry = Arc::new(EngineRegistry::new());
        let recorded = Arc::new(Recorded::default());
        let events: Arc<RwLock<Arc<dyn AnalysisEventSink>>> = Arc::new(RwLock::new(Arc::clone(
            &recorded,
        )
            as Arc<dyn AnalysisEventSink>));
        Setup {
            searcher: MateSearcher::with_idle_limit(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
                events,
                idle_limit,
            ),
            recorded,
            registry,
            engine: path.to_str().expect("パス").to_string(),
            dir,
        }
    }

    impl Setup {
        async fn start(&self, limit: Option<Duration>) -> Result<String, MateStartFailure> {
            let reservation = self.searcher.reserve().await;
            self.searcher
                .start(
                    reservation,
                    &self.engine,
                    &StartInput::default(),
                    HIRATE.to_string(),
                    limit,
                )
                .await
        }

        async fn conclusion(&self) -> MateConclusion {
            wait_until("詰み探索の終わり", || {
                !self.recorded.finished().is_empty()
            })
            .await;
            self.recorded.finished().pop().expect("終わり").conclusion
        }

        fn seen(&self) -> Vec<String> {
            seen(&self.dir)
        }

        fn close(self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn seen(dir: &Path) -> Vec<String> {
        std::fs::read_to_string(dir.join("seen.log"))
            .unwrap_or_default()
            .lines()
            .map(str::to_string)
            .collect()
    }

    async fn wait_until(what: &str, condition: impl Fn() -> bool) {
        for _ in 0..1000 {
            if condition() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("上限内に起きない: {what}");
    }

    #[tokio::test]
    async fn the_limit_goes_out_in_milliseconds_or_as_infinite() {
        let s = setup("mate-limit", &script("echo 'checkmate nomate'", ":")).await;
        s.start(Some(Duration::from_secs(30)))
            .await
            .expect("始まる");
        assert_eq!(s.conclusion().await, MateConclusion::NoMate);
        s.start(None).await.expect("始まる");
        wait_until("2本目の終わり", || s.recorded.finished().len() == 2).await;
        let seen = s.seen();
        assert!(seen.contains(&"go mate 30000".to_string()), "{seen:?}");
        assert!(seen.contains(&"go mate infinite".to_string()), "{seen:?}");
        s.close();
    }

    #[tokio::test]
    async fn info_lines_become_candidates() {
        let s = setup(
            "mate-info",
            &script(
                "echo 'info depth 5 multipv 1 score mate 3 pv 7g7f'; echo 'checkmate 7g7f'",
                ":",
            ),
        )
        .await;
        let session = s.start(None).await.expect("始まる");
        let conclusion = s.conclusion().await;
        assert_eq!(
            conclusion,
            MateConclusion::Mate {
                moves: vec!["7g7f".to_string()]
            }
        );
        assert!(s.recorded.updates() >= 1);
        let finished = s.recorded.finished().pop().expect("終わり");
        assert_eq!(finished.session_id, session);
        assert_eq!(finished.result.candidates.len(), 1);
        s.close();
    }

    #[tokio::test]
    async fn a_burst_of_info_lines_is_sent_paced_and_the_last_is_not_held() {
        let s = setup(
            "mate-paced",
            &script(
                r#"i=1; while [ $i -le 200 ]; do echo "info depth $i multipv 1 score cp 0 pv 7g7f"; i=$((i+1)); done"#,
                "echo 'checkmate nomate'",
            ),
        )
        .await;
        s.start(None).await.expect("始まる");
        let last_depth = || {
            let events = s.recorded.0.lock().expect("記録");
            events.iter().rev().find_map(|e| match e {
                AnalysisEvent::MateUpdate(u) => u.result.candidates.first().and_then(|c| c.depth),
                _ => None,
            })
        };
        wait_until("最後の行の更新", || last_depth() == Some(200)).await;
        assert!(
            s.recorded.updates() < 20,
            "間引いていない: {}",
            s.recorded.updates()
        );
        s.searcher.stop().await;
        s.close();
    }

    #[tokio::test]
    async fn each_answer_has_its_own_conclusion() {
        for (answer, expected) in [
            ("checkmate nomate", MateConclusion::NoMate),
            ("checkmate timeout", MateConclusion::Timeout),
            ("checkmate notimplemented", MateConclusion::NotSupported),
            ("bestmove 7g7f", MateConclusion::NotSupported),
            ("checkmate none", MateConclusion::Unreadable),
            ("checkmate", MateConclusion::Unreadable),
        ] {
            let s = setup("mate-answers", &script(&format!("echo '{answer}'"), ":")).await;
            s.start(None).await.expect("始まる");
            assert_eq!(s.conclusion().await, expected, "{answer}");
            s.close();
        }
    }

    #[tokio::test]
    async fn stopping_sends_stop_and_concludes_cancelled() {
        let s = setup(
            "mate-stop",
            &script(
                "echo 'info depth 1 multipv 1 score cp 1 pv 7g7f'",
                "echo 'checkmate timeout'",
            ),
        )
        .await;
        s.start(None).await.expect("始まる");
        wait_until("途中経過", || s.recorded.updates() > 0).await;
        s.searcher.stop().await;
        assert_eq!(
            s.recorded.finished().pop().expect("終わり").conclusion,
            MateConclusion::Cancelled
        );
        assert!(s.seen().contains(&"stop".to_string()));
        s.start(None).await.expect("始まる");
        assert_eq!(s.seen().iter().filter(|l| *l == "usi").count(), 1);
        s.searcher.stop().await;
        s.close();
    }

    #[tokio::test]
    async fn stopping_nothing_does_nothing() {
        let s = setup("mate-idle-stop", &script(":", ":")).await;
        s.searcher.stop().await;
        assert!(s.recorded.finished().is_empty());
        s.close();
    }

    #[tokio::test]
    async fn an_engine_that_does_not_answer_stop_is_killed_and_restarted() {
        let s = setup("mate-deaf", &script(":", ":")).await;
        s.start(None).await.expect("始まる");
        s.searcher.stop().await;
        assert_eq!(
            s.recorded.finished().pop().expect("終わり").conclusion,
            MateConclusion::StopUnanswered
        );
        assert!(s.registry.ids().await.is_empty(), "落としていない");
        s.start(None).await.expect("起こし直せる");
        assert_eq!(s.seen().iter().filter(|l| *l == "usi").count(), 2);
        s.searcher.stop().await;
        s.close();
    }

    #[tokio::test]
    async fn an_unused_engine_is_ended_after_the_idle_limit() {
        let s = setup_with_idle_limit(
            "mate-idle-end",
            &script("echo 'checkmate nomate'", ":"),
            Duration::from_millis(200),
        )
        .await;
        s.start(None).await.expect("始まる");
        s.conclusion().await;
        assert_eq!(s.registry.ids().await.len(), 1, "終わった直後に落とした");

        for _ in 0..200 {
            if s.registry.ids().await.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(
            s.registry.ids().await.is_empty(),
            "使っていないエンジンが残っている"
        );
        assert!(
            s.recorded
                .0
                .lock()
                .expect("記録")
                .iter()
                .any(|e| matches!(e, AnalysisEvent::MateEngineEnded)),
            "落としたことを知らせていない"
        );
        wait_until("`quit` を受ける", || {
            s.seen().iter().any(|l| l == "quit")
        })
        .await;

        s.start(None).await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 2).await;
        assert_eq!(s.seen().iter().filter(|l| *l == "usi").count(), 2);
        s.close();
    }

    #[tokio::test]
    async fn a_search_within_the_idle_limit_restarts_the_wait() {
        const LIMIT: Duration = Duration::from_millis(600);
        let s = setup_with_idle_limit(
            "mate-idle-again",
            &script("echo 'checkmate nomate'", ":"),
            LIMIT,
        )
        .await;
        s.start(None).await.expect("始まる");
        s.conclusion().await;
        tokio::time::sleep(LIMIT / 2).await;
        s.start(None).await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 2).await;

        tokio::time::sleep(LIMIT * 2 / 3).await;
        assert_eq!(
            s.registry.ids().await.len(),
            1,
            "1本目の終わりから数えて落とした"
        );
        assert_eq!(
            s.seen().iter().filter(|l| *l == "usi").count(),
            1,
            "使い回していない"
        );
        s.close();
    }

    #[tokio::test]
    async fn an_engine_that_exits_is_reported_and_restarted() {
        let s = setup("mate-exit", &script("exit 1", ":")).await;
        s.start(None).await.expect("始まる");
        assert_eq!(s.conclusion().await, MateConclusion::EngineExited);
        assert!(s.registry.ids().await.is_empty(), "残している");
        s.start(None).await.expect("起こし直せる");
        assert_eq!(s.seen().iter().filter(|l| *l == "usi").count(), 2);
        s.close();
    }

    #[tokio::test]
    async fn the_engine_is_kept_for_the_same_settings_and_parked_for_others() {
        let s = setup("mate-reuse", &script("echo 'checkmate nomate'", ":")).await;
        s.start(None).await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 1).await;
        s.start(None).await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 2).await;
        assert_eq!(
            s.seen().iter().filter(|l| *l == "usi").count(),
            1,
            "同じ設定なのに入れ替えた"
        );

        let reservation = s.searcher.reserve().await;
        let input = StartInput {
            eval_path: Some("/nonexistent/nn.bin".to_string()),
            ..StartInput::default()
        };
        s.searcher
            .start(reservation, &s.engine, &input, HIRATE.to_string(), None)
            .await
            .expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 3).await;
        assert_eq!(
            s.seen().iter().filter(|l| *l == "usi").count(),
            2,
            "使い回した"
        );
        assert_eq!(
            s.registry.ids().await.len(),
            2,
            "前のエンジンを待機させていない"
        );

        s.start(None).await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 4).await;
        assert_eq!(
            s.seen().iter().filter(|l| *l == "usi").count(),
            2,
            "待機していたエンジンを使わずに起こした"
        );
        s.close();
    }

    #[tokio::test]
    async fn a_light_value_change_is_sent_to_the_same_engine() {
        let body = script("echo 'checkmate nomate'", ":").replace(
            "printf 'id name Mate\\nusiok\\n'",
            "printf 'id name Mate\\noption name Threads type spin default 1 min 1 max 64\\nusiok\\n'",
        );
        assert!(body.contains("Threads"), "{body}");
        let s = setup("mate-light", &body).await;
        let s = &s;
        let start = |threads: &str| {
            let input = StartInput {
                values: vec![SetOptionValue {
                    name: "Threads".to_string(),
                    value: threads.to_string(),
                }],
                ..StartInput::default()
            };
            async move {
                let reservation = s.searcher.reserve().await;
                s.searcher
                    .start(reservation, &s.engine, &input, HIRATE.to_string(), None)
                    .await
            }
        };
        start("1").await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 1).await;
        start("3").await.expect("始まる");
        wait_until("終わり", || s.recorded.finished().len() == 2).await;
        let seen = s.seen();
        assert_eq!(seen.iter().filter(|l| *l == "usi").count(), 1, "再起動した");
        assert!(
            seen.contains(&"setoption name Threads value 3".to_string()),
            "{seen:?}"
        );
        assert_eq!(seen.iter().filter(|l| *l == "isready").count(), 2);
        let _ = std::fs::remove_dir_all(&s.dir);
    }

    #[tokio::test]
    async fn starting_again_ends_the_running_search() {
        let s = setup(
            "mate-again",
            &script(
                "echo 'info depth 1 multipv 1 score cp 1 pv 7g7f'",
                "echo 'checkmate timeout'",
            ),
        )
        .await;
        let first = s.start(None).await.expect("始まる");
        let second = s.start(None).await.expect("始まる");
        assert_ne!(first, second);
        let finished = s.recorded.finished();
        assert_eq!(finished.len(), 1);
        assert_eq!(finished[0].session_id, first);
        assert_eq!(finished[0].conclusion, MateConclusion::Cancelled);
        s.searcher.stop().await;
        s.close();
    }

    #[tokio::test]
    async fn stopping_while_the_engine_starts_supersedes_the_start() {
        let s = Arc::new(
            setup(
                "mate-cancel-start",
                &script_with(":", ":", "sleep 30; echo readyok"),
            )
            .await,
        );
        let start = tokio::spawn({
            let s = Arc::clone(&s);
            async move { s.start(None).await }
        });
        wait_until("usi を受ける", || {
            s.seen().iter().any(|l| l == "isready")
        })
        .await;
        s.searcher.stop().await;
        let started = tokio::time::timeout(Duration::from_secs(10), start)
            .await
            .expect("起動を待ち続けている")
            .expect("task");
        assert!(
            matches!(started, Err(MateStartFailure::Superseded)),
            "{started:?}"
        );
        assert!(
            s.registry.ids().await.is_empty(),
            "取り消したエンジンが残っている"
        );
        assert!(
            s.recorded.finished().is_empty(),
            "始めていないのに終わりを流した"
        );

        let stale = s.searcher.reserve().await;
        s.searcher.stop().await;
        let started = s
            .searcher
            .start(
                stale,
                &s.engine,
                &StartInput::default(),
                HIRATE.to_string(),
                None,
            )
            .await;
        assert!(
            matches!(started, Err(MateStartFailure::Superseded)),
            "{started:?}"
        );
        let Ok(s) = Arc::try_unwrap(s) else {
            panic!("持ち手が残っている")
        };
        s.close();
    }

    fn slow_to_stop() -> String {
        script(
            "echo 'info depth 1 multipv 1 score cp 1 pv 7g7f'",
            "sleep 1; echo 'checkmate timeout'",
        )
    }

    #[tokio::test]
    async fn a_second_stop_waits_for_the_same_end() {
        let s = Arc::new(setup("mate-two-stops", &slow_to_stop()).await);
        s.start(None).await.expect("始まる");
        let first = tokio::spawn({
            let s = Arc::clone(&s);
            async move { s.searcher.stop().await }
        });
        wait_until("stop が届く", || s.seen().iter().any(|l| l == "stop")).await;
        assert!(s.recorded.finished().is_empty(), "もう終わっている");

        s.searcher.stop().await;

        assert_eq!(s.recorded.finished().len(), 1, "終わる前に返った");
        first.await.expect("task");
        let Ok(s) = Arc::try_unwrap(s) else {
            panic!("持ち手が残っている")
        };
        s.close();
    }

    #[tokio::test]
    async fn an_overtaken_start_leaves_the_newer_search_running() {
        let s = Arc::new(setup("mate-overtaken", &slow_to_stop()).await);
        let running = s.start(None).await.expect("始まる");
        let older = s.searcher.reserve().await;
        let old_start = tokio::spawn({
            let s = Arc::clone(&s);
            async move {
                s.searcher
                    .start(
                        older,
                        &s.engine,
                        &StartInput::default(),
                        HIRATE.to_string(),
                        None,
                    )
                    .await
            }
        });
        wait_until("stop が届く", || s.seen().iter().any(|l| l == "stop")).await;

        let newer = s.start(None).await.expect("新しい方は始まる");

        let old = old_start.await.expect("task");
        assert!(matches!(old, Err(MateStartFailure::Superseded)), "{old:?}");
        let late = s
            .searcher
            .start(
                older,
                &s.engine,
                &StartInput::default(),
                HIRATE.to_string(),
                None,
            )
            .await;
        assert!(
            matches!(late, Err(MateStartFailure::Superseded)),
            "{late:?}"
        );
        let finished = s.recorded.finished();
        assert_eq!(finished.len(), 1, "新しい探索まで終わらせた: {finished:?}");
        assert_eq!(finished[0].session_id, running);
        s.searcher.stop().await;
        assert_eq!(s.recorded.finished()[1].session_id, newer);
        let Ok(s) = Arc::try_unwrap(s) else {
            panic!("持ち手が残っている")
        };
        s.close();
    }

    #[tokio::test]
    async fn an_engine_that_died_between_searches_is_restarted_at_once() {
        let s = setup("mate-died", &script("echo 'checkmate nomate'; exit 0", ":")).await;
        for n in 1..=2 {
            s.start(None).await.expect("始まる");
            wait_until("終わり", || s.recorded.finished().len() == n).await;
            let id = s
                .searcher
                .inner
                .lock()
                .await
                .engine
                .as_ref()
                .map(|e| e.id.clone());
            let id = id.expect("エンジンを持っている");
            for _ in 0..200 {
                if !s.searcher.is_alive(&id).await {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }
        assert_eq!(s.seen().iter().filter(|l| *l == "usi").count(), 2);
        s.close();
    }

    #[tokio::test]
    async fn an_engine_that_ignores_the_limit_is_stopped_and_not_supported() {
        let s = setup("mate-overrun", &script(":", "echo 'bestmove 7g7f'")).await;
        s.start(Some(Duration::from_millis(50)))
            .await
            .expect("始まる");
        assert_eq!(s.conclusion().await, MateConclusion::NotSupported);
        s.close();
    }

    #[test]
    fn the_conclusion_at_the_limit_follows_the_reply() {
        let at_limit = |reply| conclusion_at_limit(StopAnswer::Answered(reply), None);
        assert_eq!(at_limit(StopReply::BestMove), MateConclusion::NotSupported);
        assert_eq!(
            at_limit(StopReply::AlreadyAnswered),
            MateConclusion::Timeout
        );
        assert_eq!(
            at_limit(StopReply::Checkmate(MateAnswer::Answer(Checkmate::Timeout))),
            MateConclusion::Timeout
        );
        assert_eq!(
            at_limit(StopReply::Checkmate(MateAnswer::Answer(Checkmate::NoMate))),
            MateConclusion::NoMate
        );
    }

    #[tokio::test]
    async fn a_bestmove_with_a_proven_mate_is_a_win_found() {
        let win = |plies, moves: &[&str]| MateConclusion::WinFound {
            plies,
            moves: moves.iter().map(|m| (*m).to_string()).collect(),
        };
        for (lines, expected) in [
            (
                "info depth 1 multipv 1 score mate 1 pv G*5b",
                win(1, &["G*5b"]),
            ),
            (
                "info depth 9 multipv 1 score mate 3 pv G*5b",
                win(3, &["G*5b"]),
            ),
            (
                "info depth 1 multipv 2 score mate 1 pv G*5b",
                MateConclusion::NotSupported,
            ),
            (
                "info depth 1 multipv 1 score mate 1 lowerbound pv G*5b",
                MateConclusion::NotSupported,
            ),
            (
                "info depth 1 multipv 1 score mate -2 pv 5i5h",
                MateConclusion::NotSupported,
            ),
        ] {
            let s = setup(
                "mate-win-found",
                &script(&format!("echo '{lines}'; echo 'bestmove G*5b'"), ":"),
            )
            .await;
            s.start(None).await.expect("始まる");
            assert_eq!(s.conclusion().await, expected, "{lines}");
            s.close();
        }
    }

    #[test]
    fn the_last_best_line_decides_the_win() {
        let mut win = None;
        let mut note = |line: &str| {
            let oxshogi_usi::EngineCommand::Info(params) =
                line.parse::<oxshogi_usi::EngineCommand>().expect("解ける")
            else {
                panic!("{line}")
            };
            note_win(&params, &mut win);
            win.clone()
        };
        assert!(note("info depth 1 score mate 3 pv G*5b").is_some());
        assert!(note("info nps 100").is_some());
        assert!(note("info depth 2 score cp 100 pv G*5b").is_none());
    }

    #[tokio::test]
    async fn a_win_found_before_the_limit_is_kept() {
        let s = setup(
            "mate-win-limit",
            &script(
                "echo 'info depth 1 multipv 1 score mate 1 pv G*5b'",
                "echo 'bestmove G*5b'",
            ),
        )
        .await;
        s.start(Some(Duration::from_millis(50)))
            .await
            .expect("始まる");
        assert!(matches!(
            s.conclusion().await,
            MateConclusion::WinFound { plies: 1, .. }
        ));
        s.close();
    }
}
