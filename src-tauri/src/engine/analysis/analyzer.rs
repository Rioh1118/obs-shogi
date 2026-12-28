//! 検討のエンジンの起動、起動の取り消し、検討のセッション。どのプロセスを検討で使用するかと、起動と停止の
//! リクエストの順序を隠蔽する。

use crate::engine::candidates::{apply_info_params, UpdatePacer, UPDATE_INTERVAL};

use super::start::{self, cancelled_start};
use crate::engine::pool::{keeps_heavy_values, Applied, EnginePool, Origin, Parked, Role};
use crate::engine::protocol::search::{LateAnswer, MateAnswer, Search, SearchLine, StopAnswer};
use crate::engine::protocol::{contains_usi_breaking_char, EngineEndWatch, UsiProtocol};
use crate::engine::registry::{EngineId, EngineProcess, EngineRegistry};
use crate::engine::start_input::{validate_input, StartInput, EVAL_STAT_TIMEOUT};
use crate::engine::types::*;
use oxshogi_usi::{Checkmate, GoParams};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot, watch, Mutex, OwnedRwLockWriteGuard, RwLock};
use tokio_util::sync::CancellationToken;

const LOGT: &str = "obs_shogi::engine::analysis::analyzer";

const ANALYSIS_STOP_GRACE: Duration = Duration::from_secs(3);

#[derive(Debug)]
enum AnalysisStreamItem {
    Update(AnalysisResult),
    Finished(AnalysisResult),
}

fn answer_stop_request(reply: Option<StopReply>, stopped: &Result<StopOutcome, EngineError>) {
    let outcome = match stopped {
        Ok(outcome) => *outcome,
        Err(e) => {
            log::debug!(target: LOGT, "stop: answered as stopped: {e}");
            StopOutcome::Stopped
        }
    };
    if let Some(reply) = reply {
        let _ = reply.send(outcome);
    }
}

async fn wait_for_late_answer(late: LateAnswer, unanswered: Arc<watch::Sender<bool>>) {
    match late.wait().await {
        Ok(()) => log::info!(target: LOGT, "stop: the engine answered late"),
        Err(e) => log::debug!(target: LOGT, "stop: ended before a late answer: {e}"),
    }
    unanswered.send_replace(false);
}

/// 検討のエンジンと、検討のセッション。どちらも同時に1つまでである
pub struct EngineAnalyzer {
    registry: Arc<EngineRegistry>,
    pool: Arc<EnginePool>,

    active_session: Arc<RwLock<Option<String>>>,

    unanswered: Arc<watch::Sender<bool>>,

    startup: Arc<Mutex<Startup>>,

    start_gate: Arc<RwLock<()>>,
}

#[derive(Default)]
struct Startup {
    engine_id: Option<EngineId>,
    current_position: Option<String>,
    search_stop: Option<oneshot::Sender<StopReply>>,
    generation: u64,
    cancel: Option<CancellationToken>,
    latest_request: Request,
    started_by: Request,
    started_with: Option<StartedWith>,
}

struct StartedWith {
    engine_path: String,
    input: StartInput,
    outcome: StartOutcome,
    origin: Origin,
    applied: Applied,
}

/// 対局に貸したプロセスの代わりを起動する、`EngineAnalyzer::refill` の引数。ドロップするまで、
/// `EngineAnalyzer::wait_started` を待たせる
pub struct Refill {
    generation: u64,
    cancel: CancellationToken,
    /// 貸したプロセスを起動したリクエストの番号
    pub request: Request,
    engine_path: String,
    input: StartInput,
    _gate: OwnedRwLockWriteGuard<()>,
}

impl Startup {
    fn is_superseded(&self, request: Request) -> bool {
        request < self.latest_request
    }
}

/// 検討のエンジンの起動と停止のリクエストの番号。フロントエンドが、リクエストのたびに大きくする。処理済みの
/// 番号より小さい番号のリクエストは拒否する
pub type Request = u64;

type StopReply = oneshot::Sender<StopOutcome>;

/// 検討のエンジンを使用できるかどうか
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Readiness {
    Loaded,
    /// 起動の処理中
    Starting,
    Absent,
}

/// `EngineAnalyzer::close_session` の結果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionEnd {
    Ended,
    /// セッションがなかった
    AlreadyGone,
    /// 別のセッションが実行中なので、解放していない
    NotRunning,
}

/// 1つのセッションの結果を受信する値
pub struct SessionStream {
    session_id: String,
    receiver: mpsc::UnboundedReceiver<AnalysisStreamItem>,
    active: Arc<RwLock<Option<String>>>,
}

impl SessionStream {
    pub fn session_id(&self) -> &str {
        &self.session_id
    }

    /// 次の結果を待って返す。探索が終了した場合は `None` を返す。
    ///
    /// セッションを解放した後に届いた結果は返さない。`SessionItem::Complete` または `None` を返す場合は、返す前に
    /// セッションを解放する。
    pub async fn next(&mut self) -> Option<SessionItem> {
        while let Some(item) = self.receiver.recv().await {
            match item {
                AnalysisStreamItem::Update(result) => {
                    if self.active.read().await.as_deref() == Some(self.session_id.as_str()) {
                        return Some(SessionItem::Update(self.update(result)));
                    }
                }
                AnalysisStreamItem::Finished(result) => {
                    if clear_if_active(&self.active, &self.session_id).await {
                        return Some(SessionItem::Complete(self.update(result)));
                    }
                }
            }
        }
        clear_if_active(&self.active, &self.session_id).await;
        None
    }

    fn update(&self, result: AnalysisResult) -> AnalysisUpdate {
        AnalysisUpdate {
            session_id: self.session_id.clone(),
            result,
        }
    }
}

/// セッションの結果
#[derive(Debug)]
pub enum SessionItem {
    Update(AnalysisUpdate),
    /// エンジンが自分で探索を完了した。停止した探索では返さない
    Complete(AnalysisUpdate),
}

async fn clear_if_active(active: &RwLock<Option<String>>, session_id: &str) -> bool {
    let mut active = active.write().await;
    if active.as_deref() == Some(session_id) {
        *active = None;
        true
    } else {
        false
    }
}

pub(super) fn new_session_id() -> String {
    format!("infinite_{}", uuid::Uuid::new_v4())
}

impl EngineAnalyzer {
    pub fn new(registry: Arc<EngineRegistry>, pool: Arc<EnginePool>) -> Self {
        Self {
            registry,
            pool,
            active_session: Arc::new(RwLock::new(None)),
            unanswered: Arc::new(watch::channel(false).0),
            startup: Arc::new(Mutex::new(Startup::default())),
            start_gate: Arc::new(RwLock::new(())),
        }
    }

    /// 実行中の起動の処理が終了するまで待つ。起動の処理中ではない場合は、すぐに返る。
    pub async fn wait_started(&self) {
        drop(self.start_gate.read().await);
    }

    #[cfg(unix)]
    #[cfg(test)]
    pub async fn process_ids(&self) -> Vec<EngineId> {
        self.registry.ids().await
    }

    /// 検討のエンジンを使用できるかどうかを返す。
    pub async fn readiness(&self) -> Readiness {
        if self.protocol().await.is_ok() {
            Readiness::Loaded
        } else if self.start_gate.try_read().is_err() {
            Readiness::Starting
        } else {
            Readiness::Absent
        }
    }

    #[cfg(test)]
    pub async fn held_id(&self) -> Option<EngineId> {
        self.startup.lock().await.engine_id.clone()
    }

    /// 検討のエンジンの終了を待つ future を返す。エンジンがない場合は `None` を返す。
    ///
    /// 終了した時点で、対局に貸したか、別のエンジンに変更していた場合は、future が `None` を返す。
    pub async fn watch_held_end(
        &self,
    ) -> Option<
        impl std::future::Future<Output = Option<(EngineEnd, EngineEndWatch)>> + Send + 'static,
    > {
        let id = self.startup.lock().await.engine_id.clone()?;
        let process = self.registry.get(&id).await?;
        let mut watch = process.protocol().end_watch();
        let startup = Arc::clone(&self.startup);
        Some(async move {
            let end = watch.wait().await;
            if startup.lock().await.engine_id.as_deref() != Some(id.as_str()) {
                log::debug!(target: LOGT, "engine {id} ended after it was let go");
                return None;
            }
            Some((end, watch))
        })
    }

    /// 検討で使用していないプロセスを、対局に貸す。`origin` が異なる場合、`fits` が偽を返す場合、セッションがある
    /// 場合、起動または探索の実行中の場合は、待たないで `None` を返す。
    ///
    /// 貸した後は、検討のエンジンがない状態になる。呼び出し側は、戻り値の `Refill` を `refill` に渡す。
    pub async fn lend_idle(
        &self,
        origin: &Origin,
        fits: &(dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Option<(Parked, Refill)> {
        let gate = Arc::clone(&self.start_gate).try_write_owned().ok()?;
        if self.active_session.read().await.is_some() {
            return None;
        }
        let mut startup = self.startup.lock().await;
        if startup.cancel.is_some() || *self.unanswered.borrow() {
            return None;
        }
        let started_with = startup.started_with.as_ref()?;
        if started_with.origin != *origin {
            return None;
        }
        let id = startup.engine_id.clone()?;
        let process = self.registry.get(&id).await?;
        if !process.protocol().is_idle() {
            return None;
        }
        let parked = Parked {
            process,
            origin: started_with.origin.clone(),
            role: Role::Analysis,
            applied: started_with.applied.clone(),
            after_game: false,
        };
        if !fits(&parked) {
            return None;
        }
        let started_with = startup.started_with.take()?;
        startup.engine_id = None;
        startup.current_position = None;
        startup.generation += 1;
        let cancel = CancellationToken::new();
        startup.cancel = Some(cancel.clone());
        log::info!(target: LOGT, "lend_idle: lent {id} to a game; starting another");
        let refill = Refill {
            generation: startup.generation,
            cancel,
            request: startup.started_by,
            engine_path: started_with.engine_path,
            input: started_with.input,
            _gate: gate,
        };
        Some((parked, refill))
    }

    /// `lend_idle` で貸したプロセスの代わりを、同じ設定で起動する。エラーは `start_engine` と同じである。
    pub async fn refill(&self, refill: Refill) -> Result<StartOutcome, EngineError> {
        let Refill {
            generation,
            cancel,
            request,
            engine_path,
            input,
            _gate,
        } = refill;
        self.start_from(generation, cancel, &engine_path, &input, request)
            .await
    }

    /// 検討のエンジンを起動して、`readyok` を待つ。
    ///
    /// 同じ設定のプロセスが使用できる場合は、起動しないで、前の起動の結果を返す。その他の場合は、実行中の起動を
    /// 取り消して、前のプロセスを待機させる。`readyok` を待つ時間に上限はない。
    ///
    /// # エラー
    ///
    /// - `EngineError::Cancelled`: `request` が処理済みの番号より小さい、または、待っている間に次の `start_engine` か
    ///   `shutdown` が呼び出された
    /// - `EngineError::InvalidState`: 送れない値がある。この場合も、前のプロセスは検討で使用しなくなる
    /// - その他は `start::start` のエラーを返す
    pub async fn start_engine(
        &self,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Result<StartOutcome, EngineError> {
        if let Some(outcome) = self.reuse_loaded(engine_path, input, request).await {
            log::debug!(target: LOGT, "start_engine: reused the started_with engine");
            return Ok(outcome);
        }
        let Some((generation, cancel)) = self.begin_start(request).await else {
            return Err(superseded_request());
        };
        let _gate = self.start_gate.write().await;
        self.start_from(generation, cancel, engine_path, input, request)
            .await
    }

    async fn start_from(
        &self,
        generation: u64,
        cancel: CancellationToken,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Result<StartOutcome, EngineError> {
        if let Err(e) = validate_input(input) {
            let mut startup = self.startup.lock().await;
            if startup.generation == generation {
                startup.cancel = None;
            }
            return Err(e);
        }

        let origin = Origin::read(
            engine_path,
            None,
            input.eval_path.as_deref(),
            input.book.as_ref(),
            EVAL_STAT_TIMEOUT,
        )
        .await;
        if let Some(outcome) = self
            .borrow(engine_path, input, &origin, generation, request, &cancel)
            .await?
        {
            return Ok(outcome);
        }

        let started = start::start(&self.registry, engine_path, input, &cancel).await;
        let (process, warnings, applied) = match started {
            Ok(started) => (started.process, started.warnings, started.applied),
            Err(e) if cancel.is_cancelled() => {
                log::debug!(target: LOGT, "start_engine: failed after it was cancelled: {e}");
                return Err(cancelled_start());
            }
            Err(e) => return Err(e),
        };
        let info = self.publish(generation, request, process).await?;
        let outcome = StartOutcome { info, warnings };
        self.remember(generation, engine_path, input, &outcome, origin, applied)
            .await;
        Ok(outcome)
    }

    async fn borrow(
        &self,
        engine_path: &str,
        input: &StartInput,
        origin: &Origin,
        generation: u64,
        request: Request,
        cancel: &CancellationToken,
    ) -> Result<Option<StartOutcome>, EngineError> {
        let bound = |parked: &Parked| {
            start::bind_for(
                &parked.process.info.options,
                input,
                origin.eval_target(),
                parked.applied.book_path_support,
            )
        };
        let fits = |parked: &Parked| keeps_heavy_values(parked, &bound(parked).options);
        let Some(parked) = self.pool.take(Role::Analysis, origin, fits).await else {
            return Ok(None);
        };
        let bound = bound(&parked);
        let mut warnings = bound.warnings;
        warnings.extend(parked.applied.load_warnings.iter().cloned());
        let id = parked.process.id.clone();
        let parked = match self
            .pool
            .refit(parked, Role::Analysis, bound.options, None, cancel)
            .await
        {
            Ok(parked) => parked,
            Err(_) if cancel.is_cancelled() => return Err(cancelled_start()),
            Err(e) => {
                log::warn!(target: LOGT, "start_engine: could not reuse_loaded {id}; starting another: {e}");
                return Ok(None);
            }
        };
        log::info!(target: LOGT, "start_engine: reused {id}");
        let info = self
            .publish(generation, request, Arc::clone(&parked.process))
            .await?;
        let outcome = StartOutcome { info, warnings };
        self.remember(
            generation,
            engine_path,
            input,
            &outcome,
            parked.origin,
            parked.applied,
        )
        .await;
        Ok(Some(outcome))
    }

    async fn remember(
        &self,
        generation: u64,
        engine_path: &str,
        input: &StartInput,
        outcome: &StartOutcome,
        origin: Origin,
        applied: Applied,
    ) {
        let mut startup = self.startup.lock().await;
        if startup.generation == generation {
            startup.started_with = Some(StartedWith {
                engine_path: engine_path.to_string(),
                input: input.clone(),
                outcome: outcome.clone(),
                origin,
                applied,
            });
        }
    }

    async fn reuse_loaded(
        &self,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Option<StartOutcome> {
        let mut startup = self.startup.lock().await;
        if startup.is_superseded(request) || startup.cancel.is_some() || *self.unanswered.borrow() {
            return None;
        }
        let started_with = startup.started_with.as_ref()?;
        if started_with.engine_path != engine_path
            || format!("{:?}", started_with.input) != format!("{input:?}")
        {
            return None;
        }
        let id = startup.engine_id.clone()?;
        let idle = match self.registry.get(&id).await {
            Some(process) => process.protocol().is_idle(),
            None => false,
        };
        if !idle {
            return None;
        }
        let outcome = started_with.outcome.clone();
        startup.latest_request = request;
        startup.started_by = request;
        startup.current_position = None;
        Some(outcome)
    }

    async fn begin_start(&self, request: Request) -> Option<(u64, CancellationToken)> {
        let cancel = CancellationToken::new();
        let generation = self.take_over(request, Some(cancel.clone())).await?;
        Some((generation, cancel))
    }

    async fn take_over(&self, request: Request, next: Option<CancellationToken>) -> Option<u64> {
        let (generation, previous) = {
            let mut startup = self.startup.lock().await;
            if startup.is_superseded(request) {
                return None;
            }
            startup.latest_request = request;
            startup.generation += 1;
            if let Some(previous) = std::mem::replace(&mut startup.cancel, next) {
                previous.cancel();
            }
            startup.current_position = None;
            let started_with = startup.started_with.take();
            (
                startup.generation,
                startup.engine_id.take().map(|id| (id, started_with)),
            )
        };
        if let Some((id, started_with)) = previous {
            self.park_or_drop(&id, started_with).await;
        }
        Some(generation)
    }

    async fn park_or_drop(&self, id: &str, started_with: Option<StartedWith>) {
        let process = self.registry.get(id).await;
        match (started_with, process) {
            (Some(started_with), Some(process)) if !*self.unanswered.borrow() => {
                self.pool
                    .park(Parked {
                        process,
                        origin: started_with.origin,
                        role: Role::Analysis,
                        applied: started_with.applied,
                        after_game: false,
                    })
                    .await;
            }
            _ => self.drop_engine(id).await,
        }
    }

    async fn publish(
        &self,
        generation: u64,
        request: Request,
        process: Arc<EngineProcess>,
    ) -> Result<EngineInfo, EngineError> {
        let mut startup = self.startup.lock().await;
        if startup.generation != generation {
            drop(startup);
            self.registry.shutdown(&process.id).await;
            return Err(cancelled_start());
        }
        startup.cancel = None;
        startup.started_by = request;
        startup.engine_id = Some(process.id.clone());
        Ok(process.info.clone())
    }

    async fn protocol(&self) -> Result<UsiProtocol, EngineError> {
        let id = self
            .startup
            .lock()
            .await
            .engine_id
            .clone()
            .ok_or_else(|| EngineError::NotInitialized("Engine not initialized".to_string()))?;

        let process = self.registry.get(&id).await.ok_or_else(|| {
            EngineError::NotInitialized("Engine is no longer running".to_string())
        })?;

        Ok(process.protocol())
    }

    /// 検討のエンジンの使用を終了する。起動の処理中の場合は取り消す。プロセスは待機させる。`stop` に `bestmove` を
    /// 返していないプロセスは、終了させる。
    ///
    /// `request` が処理済みの番号より小さい場合は、何もしない。常に `Ok` を返す。
    pub async fn shutdown(&self, request: Request) -> Result<(), EngineError> {
        if self.take_over(request, None).await.is_none() {
            log::debug!(target: LOGT, "shutdown: superseded by a newer request");
        }
        Ok(())
    }

    async fn drop_engine(&self, id: &str) {
        if self.unanswered.send_replace(false) {
            self.registry.kill(id).await;
        } else {
            self.registry.shutdown(id).await;
        }
    }

    fn refuse_if_unanswered(&self) -> Result<(), EngineError> {
        if *self.unanswered.borrow() {
            return Err(EngineError::InvalidState(
                "the engine has not answered stop yet".to_string(),
            ));
        }
        Ok(())
    }

    /// `stop` に遅れて返る `bestmove` を待つ future を返す。プロセスを終了させた場合も完了する。
    pub fn watch_answered(&self) -> impl std::future::Future<Output = ()> + Send + 'static {
        let mut unanswered = self.unanswered.subscribe();
        async move {
            let _ = unanswered.wait_for(|waiting| !*waiting).await;
        }
    }

    /// `request` が、処理済みの番号より小さいかどうかを返す。
    pub async fn is_superseded(&self, request: Request) -> bool {
        self.startup.lock().await.is_superseded(request)
    }

    /// 最後に成功した `start_engine` のリクエストの番号を返す。起動しないで、同じ設定のプロセスを使用した場合を
    /// 含む。起動していない場合は 0 を返す。
    pub async fn started_by(&self) -> Request {
        self.startup.lock().await.started_by
    }

    /// 次の `start_session` で探索する局面を記録する。エンジンには送らない。
    ///
    /// # エラー
    ///
    /// `position` が改行を含む場合に `EngineError::CommunicationFailed`、検討のエンジンがない場合に
    /// `EngineError::NotInitialized` を返す。
    pub async fn set_position(&self, position: &str) -> Result<(), EngineError> {
        if contains_usi_breaking_char(position) {
            return Err(EngineError::CommunicationFailed(
                "position string contains forbidden control character"
                    .to_string()
                    .into(),
            ));
        }

        self.protocol().await?;
        self.startup.lock().await.current_position = Some(position.to_string());
        Ok(())
    }

    async fn start_search(
        &self,
        params: GoParams,
    ) -> Result<(Search, oneshot::Receiver<StopReply>), EngineError> {
        let protocol = self.protocol().await?;
        self.refuse_if_unanswered()?;
        let position = self.startup.lock().await.current_position.clone();
        let position = position.ok_or_else(|| {
            EngineError::InvalidState("no position has been set for this engine".to_string())
        })?;
        let search = protocol.search(position, params).await?;
        let (stop_tx, stop_rx) = oneshot::channel();
        self.startup.lock().await.search_stop = Some(stop_tx);
        Ok((search, stop_rx))
    }

    /// 検討のエンジンの直前の出力の要約を、待たないで返す。
    pub async fn recent_output(&self) -> Option<String> {
        self.protocol().await.ok()?.recent_output()
    }

    async fn start_infinite_analysis(
        &self,
    ) -> Result<mpsc::UnboundedReceiver<AnalysisStreamItem>, EngineError> {
        log::debug!(target: LOGT, "analysis.infinite.start: requested");
        let (search, stop_rx) = self
            .start_search(GoParams {
                infinite: true,
                ..GoParams::default()
            })
            .await?;

        let (result_tx, result_rx) = mpsc::unbounded_channel();
        tokio::spawn(Self::run_infinite_search(
            search,
            stop_rx,
            result_tx,
            Arc::clone(&self.unanswered),
        ));
        log::info!(target: LOGT, "analysis.infinite.started");
        Ok(result_rx)
    }

    /// `set_position` の局面で、終了条件を指定しない探索を開始する。
    ///
    /// # エラー
    ///
    /// エンジンに書き込めない場合は `StartRefusalReason::Unreachable`、セッションがある場合と、その他の場合は
    /// `StartRefusalReason::Refused` を返す。失敗した場合は、セッションが残らない。
    pub async fn start_session(&self) -> Result<SessionStream, StartRefusal> {
        let session_id = self.open_session().await.map_err(|message| {
            log::warn!(target: LOGT, "start_session: rejected: {message}");
            StartRefusal::new(StartRefusalReason::Refused, message)
        })?;
        match self.start_infinite_analysis().await {
            Ok(receiver) => Ok(SessionStream {
                session_id,
                receiver,
                active: Arc::clone(&self.active_session),
            }),
            Err(e) => {
                log::error!(target: LOGT, "start_session: could not start: {e:?}");
                self.close_session(&session_id).await;
                let reason = match e {
                    EngineError::CommunicationFailed(_) | EngineError::Timeout(_) => {
                        StartRefusalReason::Unreachable
                    }
                    _ => StartRefusalReason::Refused,
                };
                Err(StartRefusal::new(
                    reason,
                    format!("Failed to start infinite analysis: {e}"),
                ))
            }
        }
    }

    /// セッションを登録して、識別子を返す。セッションがある場合は、エラーを返す。
    pub async fn open_session(&self) -> Result<String, String> {
        let mut active = self.active_session.write().await;
        if active.is_some() {
            return Err("Analysis already running".to_string());
        }

        let session_id = new_session_id();
        *active = Some(session_id.clone());
        Ok(session_id)
    }

    /// `session_id` のセッションを解放する。探索は停止しない。
    pub async fn close_session(&self, session_id: &str) -> SessionEnd {
        let mut active = self.active_session.write().await;
        match active.as_deref() {
            Some(running) if running == session_id => {
                *active = None;
                SessionEnd::Ended
            }
            None => SessionEnd::AlreadyGone,
            Some(_) => SessionEnd::NotRunning,
        }
    }

    /// 実行中のセッションを解放して、識別子を返す。探索は停止しない。
    pub async fn close_running_session(&self) -> Option<String> {
        self.active_session.write().await.take()
    }

    #[cfg(test)]
    pub async fn active_session(&self) -> Option<String> {
        self.active_session.read().await.clone()
    }

    #[cfg(test)]
    pub fn session_lock(&self) -> Arc<RwLock<Option<String>>> {
        Arc::clone(&self.active_session)
    }

    /// 探索を停止して、`bestmove` を待つ。上限の時間までに返らない場合は `StopOutcome::Unanswered` を返す。
    ///
    /// 探索していない場合、エンジンがない場合、エンジンに書き込めない場合は、`StopOutcome::Stopped` を返す。常に
    /// `Ok` を返す。
    pub async fn stop_search(&self) -> Result<StopOutcome, EngineError> {
        if let Err(e) = self.protocol().await {
            log::debug!(target: LOGT, "stop_search: nothing to stop ({e})");
            return Ok(StopOutcome::Stopped);
        }

        if *self.unanswered.borrow() {
            return Ok(StopOutcome::Unanswered);
        }

        let Some(stop) = self.startup.lock().await.search_stop.take() else {
            return Ok(StopOutcome::Stopped);
        };
        let (reply, answer) = oneshot::channel();
        if stop.send(reply).is_err() {
            log::debug!(target: LOGT, "stop_search: the search had already ended");
            return Ok(StopOutcome::Stopped);
        }
        Ok(answer.await.unwrap_or(StopOutcome::Stopped))
    }

    async fn run_infinite_search(
        mut search: Search,
        mut stop_requested: oneshot::Receiver<StopReply>,
        result_tx: mpsc::UnboundedSender<AnalysisStreamItem>,
        unanswered: Arc<watch::Sender<bool>>,
    ) {
        log::debug!(target: LOGT, "stream: start");

        let mut current_result = AnalysisResult::default();
        let mut processed: u64 = 0;
        let mut pacer = UpdatePacer::new(UPDATE_INTERVAL);

        loop {
            let line = tokio::select! {
                biased;
                request = &mut stop_requested => {
                    let stopped = Self::stop_within_grace(search, &unanswered).await;
                    answer_stop_request(request.ok(), &stopped);
                    break;
                }
                () = pacer.held_due() => {
                    pacer.flushed();
                    if result_tx
                        .send(AnalysisStreamItem::Update(current_result.clone()))
                        .is_err()
                    {
                        log::debug!(target: LOGT, "stream: result channel closed");
                        break;
                    }
                    continue;
                }
                line = search.next_line() => line,
            };
            processed += 1;

            match line {
                Ok(Some(SearchLine::Info(info_params))) => {
                    if apply_info_params(&info_params, &mut current_result)
                        && pacer.offer()
                        && result_tx
                            .send(AnalysisStreamItem::Update(current_result.clone()))
                            .is_err()
                    {
                        log::debug!(target: LOGT, "stream: result channel closed");
                        break;
                    }
                }
                Ok(Some(SearchLine::Checkmate(checkmate_params))) => {
                    Self::process_checkmate(&checkmate_params, &mut current_result);
                    log::info!(target: LOGT, "stream: checkmate received");
                    pacer.flushed();
                    let _ = result_tx.send(AnalysisStreamItem::Update(current_result.clone()));
                }
                Ok(Some(SearchLine::BestMove(_))) => {
                    let _ = result_tx.send(AnalysisStreamItem::Finished(current_result.clone()));
                    break;
                }
                Ok(None) | Err(_) => break,
            }
        }
        log::debug!(target: LOGT, "stream: end processed={}", processed);
    }

    async fn stop_within_grace(
        search: Search,
        unanswered: &Arc<watch::Sender<bool>>,
    ) -> Result<StopOutcome, EngineError> {
        match search.stop(ANALYSIS_STOP_GRACE).await {
            StopAnswer::Answered(_) => Ok(StopOutcome::Stopped),
            StopAnswer::Unreachable(e) => Err(e),
            StopAnswer::Unanswered(late) => {
                unanswered.send_replace(true);
                log::warn!(
                    target: LOGT,
                    "stop: no bestmove within {ANALYSIS_STOP_GRACE:?}; refusing the next position and go"
                );
                tokio::spawn(wait_for_late_answer(late, Arc::clone(unanswered)));
                Ok(StopOutcome::Unanswered)
            }
        }
    }

    fn process_checkmate(answer: &MateAnswer, result: &mut AnalysisResult) {
        result.mate_sequence = Some(match answer {
            MateAnswer::Answer(Checkmate::Mate(moves)) => moves.clone(),
            MateAnswer::Answer(
                Checkmate::NoMate | Checkmate::Timeout | Checkmate::NotImplemented,
            )
            | MateAnswer::Unreadable(_) => Vec::new(),
        });
    }
}

/// 処理済みの番号より小さい番号のリクエストを拒否するエラーを返す。
pub(super) fn superseded_request() -> EngineError {
    EngineError::Cancelled("a newer request was already received".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_session_stream_passes_on_only_its_own_session() {
        let (tx, receiver) = mpsc::unbounded_channel();
        let active = Arc::new(RwLock::new(Some("other".to_string())));
        let mut stream = SessionStream {
            session_id: "mine".to_string(),
            receiver,
            active: Arc::clone(&active),
        };
        tx.send(AnalysisStreamItem::Update(AnalysisResult::default()))
            .expect("送れる");
        tx.send(AnalysisStreamItem::Finished(AnalysisResult::default()))
            .expect("送れる");
        drop(tx);

        assert!(stream.next().await.is_none(), "別のセッションの間に流した");
        assert_eq!(
            active.read().await.as_deref(),
            Some("other"),
            "別のセッションを閉じた"
        );
    }

    #[tokio::test]
    async fn a_session_stream_closes_its_session_before_the_completion() {
        let (tx, receiver) = mpsc::unbounded_channel();
        let active = Arc::new(RwLock::new(Some("mine".to_string())));
        let mut stream = SessionStream {
            session_id: "mine".to_string(),
            receiver,
            active: Arc::clone(&active),
        };
        tx.send(AnalysisStreamItem::Update(AnalysisResult::default()))
            .expect("送れる");
        tx.send(AnalysisStreamItem::Finished(AnalysisResult::default()))
            .expect("送れる");

        assert!(matches!(stream.next().await, Some(SessionItem::Update(_))));
        assert!(matches!(
            stream.next().await,
            Some(SessionItem::Complete(_))
        ));
        assert!(
            active.read().await.is_none(),
            "知らせた時点でセッションが残っている"
        );
    }

    #[cfg(unix)]
    mod starting {
        use super::*;
        use crate::engine::protocol::USI_OK_TIMEOUT;
        use crate::engine::registry::script::place_script as place;
        use std::path::Path;

        const NEVER_READY: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Silent\nusiok\n' ;;
  esac
done"#;

        const READY: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Ready\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

        fn engine(path: &Path) -> &str {
            path.to_str().expect("パス")
        }

        #[tokio::test]
        async fn a_start_returns_the_info_and_keeps_the_engine() {
            let dir = test_support::dir::temp_dir("analyzer-start-ok");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let info = analyzer
                .start_engine(engine(&path), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            assert_eq!(info.info.name, "Ready");
            assert!(
                analyzer.protocol().await.is_ok(),
                "`engine_id` に載っていない"
            );

            analyzer.shutdown(8).await.expect("外せる");
            assert!(
                analyzer.protocol().await.is_err(),
                "`engine_id` に残っている"
            );
            assert_eq!(registry.ids().await.len(), 1, "待機させずに落とした");
            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn the_engine_is_kept_for_the_same_settings_and_parked_for_others() {
            let dir = test_support::dir::temp_dir("analyzer-start-reuse_loaded");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            let first = registry.ids().await;

            let again = analyzer
                .start_engine(engine(&path), &StartInput::default(), 2)
                .await
                .expect("同じ設定でもう一度起動できる");
            assert_eq!(again.info.name, "Ready");
            assert_eq!(
                registry.ids().await,
                first,
                "同じ設定なのに起こし直している"
            );
            assert_eq!(analyzer.started_by().await, 2);

            let other = StartInput {
                eval_path: Some(dir.to_string_lossy().into_owned()),
                ..StartInput::default()
            };
            analyzer
                .start_engine(engine(&path), &other, 3)
                .await
                .expect("別の設定で起動できる");
            let both = registry.ids().await;
            assert_eq!(both.len(), 2, "前のプロセスを待機させていない");
            assert!(both.contains(&first[0]));

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 4)
                .await
                .expect("元の設定で起動できる");
            assert_eq!(
                registry.ids().await.len(),
                2,
                "待機させたプロセスを借りずに起こした"
            );

            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_light_value_change_is_sent_to_the_same_engine() {
            let dir = test_support::dir::temp_dir("analyzer-start-light");
            let path = place(
                &dir,
                "threads.sh",
                r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Ready\noption name Threads type spin default 1 min 1 max 64\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#,
            )
            .await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );
            let threads = |value: &str| StartInput {
                values: vec![SetOptionValue {
                    name: "Threads".to_string(),
                    value: value.to_string(),
                }],
                ..StartInput::default()
            };

            analyzer
                .start_engine(engine(&path), &threads("1"), 1)
                .await
                .expect("起動できる");
            let first = registry.ids().await;
            analyzer
                .start_engine(engine(&path), &threads("3"), 2)
                .await
                .expect("値を変えて起動できる");

            assert_eq!(registry.ids().await, first, "再起動した");
            let seen = std::fs::read_to_string(dir.join("seen.log")).expect("受けた行");
            assert_eq!(seen.lines().filter(|l| *l == "usi").count(), 1, "{seen}");
            assert!(seen.contains("setoption name Threads value 3"), "{seen}");
            assert!(
                analyzer.protocol().await.is_ok(),
                "`engine_id` に載っていない"
            );

            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_searching_engine_is_replaced_even_for_the_same_settings() {
            let dir = test_support::dir::temp_dir("analyzer-start-reuse_loaded-searching");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            let first = registry.ids().await;
            analyzer
                .set_position(crate::engine::protocol::machine::HIRATE)
                .await
                .expect("局面を覚える");
            let _stream = analyzer
                .start_infinite_analysis()
                .await
                .expect("検討を始められる");

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 2)
                .await
                .expect("同じ設定でもう一度起動できる");
            assert_ne!(
                registry.ids().await,
                first,
                "探索中のプロセスを使い回している"
            );

            analyzer
                .set_position(crate::engine::protocol::machine::HIRATE)
                .await
                .expect("局面を覚える");
            match tokio::time::timeout(Duration::from_secs(2), analyzer.start_infinite_analysis())
                .await
            {
                Ok(Ok(_)) => {}
                Ok(Err(e)) => panic!("次の検討を始められない: {e}"),
                Err(_) => panic!("次の検討の開始が前の探索の終わりを待っている"),
            }

            analyzer.shutdown(3).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn stopping_while_loading_cancels_and_leaves_nothing() {
            let dir = test_support::dir::temp_dir("analyzer-start-stop");
            let path = place(&dir, "silent.sh", NEVER_READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let starting = {
                let analyzer = Arc::clone(&analyzer);
                let path = path.clone();
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&path), &StartInput::default(), 2)
                        .await
                })
            };
            wait_until(|| async { !registry.ids().await.is_empty() }).await;
            analyzer.shutdown(9).await.expect("止められる");

            let result = tokio::time::timeout(Duration::from_secs(10), starting)
                .await
                .expect("止めても起動の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(result, Err(EngineError::Cancelled(_))),
                "取り消しとして返っていない: {result:?}"
            );
            assert!(
                registry.ids().await.is_empty(),
                "起動中のプロセスが残っている"
            );
            assert!(
                analyzer.protocol().await.is_err(),
                "止めたのに `engine_id` に載っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_newer_start_replaces_the_one_still_loading() {
            let dir = test_support::dir::temp_dir("analyzer-start-replace");
            let silent = place(&dir, "silent.sh", NEVER_READY).await;
            let ready = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let first = {
                let analyzer = Arc::clone(&analyzer);
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&silent), &StartInput::default(), 3)
                        .await
                })
            };
            wait_until(|| async { !registry.ids().await.is_empty() }).await;

            let info = analyzer
                .start_engine(engine(&ready), &StartInput::default(), 4)
                .await
                .expect("後の起動は通る");
            assert_eq!(info.info.name, "Ready");

            let first = tokio::time::timeout(Duration::from_secs(10), first)
                .await
                .expect("前の起動の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(first, Err(EngineError::Cancelled(_))),
                "前の起動が取り消されていない: {first:?}"
            );
            let ids = registry.ids().await;
            assert_eq!(ids.len(), 1, "残っているプロセスが1本でない: {ids:?}");
            assert_eq!(analyzer.held_id().await.as_ref(), ids.first());

            analyzer.shutdown(10).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        const NEVER_USIOK: &str = r#"while read line; do
  case "$line" in
    usi) touch saw-usi ;;
  esac
done"#;

        #[tokio::test]
        async fn stopping_before_usiok_cancels_without_waiting_for_the_limit() {
            let dir = test_support::dir::temp_dir("analyzer-start-before-usiok");
            let path = place(&dir, "mute.sh", NEVER_USIOK).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let starting = {
                let analyzer = Arc::clone(&analyzer);
                let path = path.clone();
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&path), &StartInput::default(), 5)
                        .await
                })
            };
            let saw_usi = dir.join("saw-usi");
            wait_until(|| {
                let saw_usi = saw_usi.clone();
                async move { saw_usi.exists() }
            })
            .await;
            analyzer.shutdown(11).await.expect("止められる");

            assert!(
                Duration::from_secs(10) < USI_OK_TIMEOUT,
                "待ちの上限より先に諦めていない"
            );
            let result = tokio::time::timeout(Duration::from_secs(10), starting)
                .await
                .expect("止めても `usiok` の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(result, Err(EngineError::Cancelled(_))),
                "取り消しとして返っていない: {result:?}"
            );
            assert!(
                registry.ids().await.is_empty(),
                "起動中のプロセスがレジストリに載っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_unsendable_option_still_replaces_the_start_in_flight() {
            let dir = test_support::dir::temp_dir("analyzer-start-invalid");
            let path = place(&dir, "silent.sh", NEVER_READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let first = {
                let analyzer = Arc::clone(&analyzer);
                let path = path.clone();
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&path), &StartInput::default(), 1)
                        .await
                })
            };
            wait_until(|| async { !registry.ids().await.is_empty() }).await;

            let broken = SetOptionValue {
                name: "EvalDir".to_string(),
                value: "/eval\nquit".to_string(),
            };
            let error = analyzer
                .start_engine(
                    engine(&path),
                    &StartInput {
                        values: vec![broken],
                        ..StartInput::default()
                    },
                    2,
                )
                .await
                .expect_err("改行を含む値を通している");
            assert!(matches!(error, EngineError::InvalidState(_)), "{error}");

            let first = tokio::time::timeout(Duration::from_secs(10), first)
                .await
                .expect("前の起動の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(first, Err(EngineError::Cancelled(_))),
                "前の起動が取り消されていない: {first:?}"
            );
            assert!(registry.ids().await.is_empty(), "前の起動が残っている");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_older_start_request_does_not_replace_a_newer_one() {
            let dir = test_support::dir::temp_dir("analyzer-start-stale");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 5)
                .await
                .expect("起動できる");
            let before = registry.ids().await;

            let stale = analyzer
                .start_engine(engine(&path), &StartInput::default(), 3)
                .await;
            assert!(
                matches!(stale, Err(EngineError::Cancelled(_))),
                "古い要求が通っている: {stale:?}"
            );
            assert_eq!(
                registry.ids().await,
                before,
                "古い要求が動いているエンジンを入れ替えた"
            );

            analyzer.shutdown(4).await.expect("断るだけ");
            assert_eq!(
                registry.ids().await,
                before,
                "古い停止が動いているエンジンを落とした"
            );
            assert!(
                analyzer.protocol().await.is_ok(),
                "`engine_id` から外れている"
            );

            analyzer.shutdown(6).await.expect("外せる");
            assert!(
                analyzer.protocol().await.is_err(),
                "`engine_id` に残っている"
            );
            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn started_by_names_the_request_that_started_the_running_engine() {
            let dir = test_support::dir::temp_dir("analyzer-started-by");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            for request in [5, 9] {
                analyzer
                    .start_engine(engine(&path), &StartInput::default(), request)
                    .await
                    .expect("起動できる");
                assert_eq!(analyzer.started_by().await, request);
            }

            let stale = analyzer
                .start_engine(engine(&path), &StartInput::default(), 7)
                .await;
            assert!(matches!(stale, Err(EngineError::Cancelled(_))), "{stale:?}");
            assert_eq!(
                analyzer.started_by().await,
                9,
                "断った要求の番号を名乗っている"
            );

            analyzer.shutdown(10).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        const LOGS_WHAT_IT_GETS: &str = r#"pwd > cwd.txt
while read line; do
  echo "$line" >> got.txt
  case "$line" in
    usi) printf 'id name Logged\noption name EvalFile type string default \noption name USI_Ponder type check default false\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

        #[tokio::test]
        async fn the_eval_goes_by_the_declared_name_and_cwd_is_the_engine_folder() {
            let dir = test_support::dir::temp_dir("analyzer-start-binding");
            let path = place(&dir, "logged.sh", LOGS_WHAT_IT_GETS).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let input = StartInput {
                values: vec![SetOptionValue {
                    name: "Unknown".to_string(),
                    value: "1".to_string(),
                }],
                eval_path: Some("/ai/zermelo/eval/model.bin".to_string()),
                book: None,
            };
            let outcome = analyzer
                .start_engine(engine(&path), &input, 1)
                .await
                .expect("起動できる");

            let got = std::fs::read_to_string(dir.join("got.txt")).expect("受けた行");
            assert!(
                got.contains("setoption name EvalFile value /ai/zermelo/eval/model.bin"),
                "{got}"
            );
            assert!(
                !got.contains("EvalDir"),
                "申告に無い名前を送っている: {got}"
            );
            assert!(
                !got.contains("Unknown"),
                "申告に無い利用者の値を送っている: {got}"
            );
            assert!(outcome.warnings.contains(&StartWarning::NotDeclared {
                name: "Unknown".to_string()
            }));
            let cwd = std::fs::read_to_string(dir.join("cwd.txt")).expect("cwd");
            assert_eq!(
                std::fs::canonicalize(cwd.trim()).expect("cwd"),
                std::fs::canonicalize(&dir).expect("dir"),
                "cwd が実行ファイルのフォルダでない"
            );

            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        fn book_engine(mode: &str) -> String {
            format!(
                r#"MODE={mode}
N=0
V=
while read line; do
  echo "$line" >> got.txt
  case "$line" in
    usi)
      N=$((N+1))
      if [ "$N" -gt 1 ] && [ "$MODE" = noanswer ]; then continue; fi
      printf 'id name Book\noption name BookDir type string default book\noption name BookFile type combo default standard_book.db var no_book var standard_book.db var user_book1.db\noption name USI_OwnBook type check default true\nusiok\n' ;;
    "setoption name BookFile value no_book"|"setoption name BookFile value standard_book.db"|"setoption name BookFile value user_book1.db") V= ;;
    "setoption name BookFile value "*)
      V="${{line#setoption name BookFile value }}"
      case "$MODE" in
        reject) echo "info string Error! : combo value not found, value = x" ;;
        exit) echo boom >&2; exit 1 ;;
      esac ;;
    isready)
      if [ -n "$V" ]; then
        case "$MODE" in
          read) echo "info string read book file : $V" ;;
          cantread) echo "info string Error! : can't read file : $V" ;;
        esac
      fi
      echo readyok ;;
  esac
done"#
            )
        }

        fn mybook() -> StartInput {
            StartInput {
                book: Some(BookChoice {
                    path: "/ai/li/book/mybook.db".to_string(),
                    use_in_analysis: true,
                }),
                ..StartInput::default()
            }
        }

        #[tokio::test]
        async fn a_book_outside_the_vars_is_sent_as_a_path_only_when_it_is_accepted_and_read() {
            let file = || "mybook.db".to_string();
            for (mode, sent_path, warning) in [
                (
                    "reject",
                    false,
                    Some(StartWarning::BookNameNotInVars { file: file() }),
                ),
                ("read", true, None),
                (
                    "cantread",
                    true,
                    Some(StartWarning::BookNotLoaded { file: file() }),
                ),
                (
                    "silent",
                    true,
                    Some(StartWarning::BookLoadUnconfirmed { file: file() }),
                ),
            ] {
                let dir = test_support::dir::temp_dir("analyzer-start-book-path");
                let path = place(&dir, "book.sh", &book_engine(mode)).await;
                let registry = Arc::new(EngineRegistry::new());
                let analyzer = EngineAnalyzer::new(
                    Arc::clone(&registry),
                    Arc::new(EnginePool::new(Arc::clone(&registry))),
                );

                let outcome = analyzer
                    .start_engine(engine(&path), &mybook(), 1)
                    .await
                    .expect("起動できる");

                let got = std::fs::read_to_string(dir.join("got.txt")).expect("受けた行");
                assert_eq!(
                    got.contains("setoption name BookFile value /ai/li/book/mybook.db"),
                    sent_path,
                    "{mode}: {got}"
                );
                let book_warnings: Vec<&StartWarning> = outcome
                    .warnings
                    .iter()
                    .filter(|w| {
                        matches!(
                            w,
                            StartWarning::BookNameNotInVars { .. }
                                | StartWarning::BookNotLoaded { .. }
                                | StartWarning::BookLoadUnconfirmed { .. }
                                | StartWarning::BookPathCheckTimedOut { .. }
                        )
                    })
                    .collect();
                assert_eq!(book_warnings, warning.iter().collect::<Vec<_>>(), "{mode}");

                analyzer.shutdown(2).await.expect("落とせる");
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        #[tokio::test]
        async fn no_answer_to_the_path_check_switches_the_book_off_with_its_own_warning() {
            let dir = test_support::dir::temp_dir("analyzer-start-book-noanswer");
            let path = place(&dir, "book.sh", &book_engine("noanswer")).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let outcome = analyzer
                .start_engine(engine(&path), &mybook(), 1)
                .await
                .expect("起動できる");

            assert!(
                outcome
                    .warnings
                    .contains(&StartWarning::BookPathCheckTimedOut {
                        file: "mybook.db".to_string()
                    }),
                "{:?}",
                outcome.warnings
            );
            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_that_dies_during_the_path_check_fails_with_its_output() {
            let dir = test_support::dir::temp_dir("analyzer-start-book-exit");
            let path = place(&dir, "book.sh", &book_engine("exit")).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let failed = analyzer.start_engine(engine(&path), &mybook(), 1).await;
            let message = format!("{:?}", failed.expect_err("落ちる"));
            assert!(message.contains("boom"), "{message}");
            assert!(registry.ids().await.is_empty(), "プロセスが残っている");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_path_with_a_newline_is_refused_before_starting() {
            let dir = test_support::dir::temp_dir("analyzer-start-bad-path");
            let path = place(&dir, "marked.sh", &format!("touch started\n{READY}")).await;
            let _ = std::fs::remove_file(dir.join("started"));
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            for input in [
                StartInput {
                    eval_path: Some("/ai/e\nquit/nn.bin".to_string()),
                    ..StartInput::default()
                },
                StartInput {
                    book: Some(BookChoice {
                        path: "/ai/b\nquit.db".to_string(),
                        use_in_analysis: true,
                    }),
                    ..StartInput::default()
                },
            ] {
                let error = analyzer
                    .start_engine(engine(&path), &input, 1)
                    .await
                    .expect_err("改行を含むパスを通している");
                assert!(matches!(error, EngineError::InvalidState(_)), "{error}");
                assert!(
                    registry.ids().await.is_empty(),
                    "断る前にエンジンを起こしている"
                );
                assert!(
                    !dir.join("started").exists(),
                    "断る前にエンジンを起こしている"
                );
            }
            let _ = std::fs::remove_dir_all(&dir);
        }

        async fn wait_until<F, Fut>(condition: F)
        where
            F: Fn() -> Fut,
            Fut: std::future::Future<Output = bool>,
        {
            for _ in 0..500 {
                if condition().await {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("上限内に条件が満たされない");
        }
    }
}
