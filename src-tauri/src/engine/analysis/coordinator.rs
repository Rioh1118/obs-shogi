//! 検討と詰み探索の、開始と停止の順序。2つの探索を同時に実行しないための排他と、イベントの発行を隠蔽する。

use crate::engine::logging::{shown, MAX_SUMMARY_LEN};

use super::analyzer::{
    superseded_request, EngineAnalyzer, Readiness, Refill, Request, SessionEnd, SessionItem,
    SessionStream,
};
use super::events::{AnalysisEvent, AnalysisEventSink, DiscardAnalysisEvents};
use super::mate_search::MateSearcher;
use crate::engine::pool::{EnginePool, Lender, Origin, Parked};
use crate::engine::registry::EngineRegistry;
use crate::engine::start_failure;
use crate::engine::start_input::StartInput;
use crate::engine::types::*;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Mutex, RwLock};

const LOGT: &str = "obs_shogi::engine::analysis::coordinator";

/// 検討と詰み探索の操作。`Lender` として、使用していないプロセスを対局に貸す
pub struct AnalysisCoordinator {
    analyzer: EngineAnalyzer,
    events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
    search_turn: Mutex<()>,
    mate: MateSearcher,
}

fn stop_start_line(session_id: &str, by: &str) -> String {
    format!(
        "stop_session: start session_id='{}' by='{}'",
        shown(session_id, MAX_SUMMARY_LEN),
        shown(by, MAX_SUMMARY_LEN)
    )
}

impl AnalysisCoordinator {
    pub fn new(registry: Arc<EngineRegistry>, pool: Arc<EnginePool>) -> Self {
        let events: Arc<RwLock<Arc<dyn AnalysisEventSink>>> =
            Arc::new(RwLock::new(Arc::new(DiscardAnalysisEvents)));
        Self {
            analyzer: EngineAnalyzer::new(Arc::clone(&registry), Arc::clone(&pool)),
            mate: MateSearcher::new(registry, pool, Arc::clone(&events)),
            events,
            search_turn: Mutex::new(()),
        }
    }

    /// イベントを受信する値を設定する。設定する前のイベントは破棄する。
    pub async fn set_events(&self, events: Arc<dyn AnalysisEventSink>) {
        *self.events.write().await = events;
    }

    async fn close_leftover_session(&self, what: &str) {
        let stale: Vec<String> = self
            .analyzer
            .close_running_session()
            .await
            .into_iter()
            .collect();
        if !stale.is_empty() {
            log::warn!(
                target: LOGT,
                "{what}: dropped {} stale session(s) {:?}",
                stale.len(),
                stale
            );
        }
    }

    /// 実行中の検討を停止して、検討のエンジンを起動する。`request` が処理済みの番号より小さい場合は、何も実行しないで
    /// `StartFailureKind::Cancelled` を返す。
    ///
    /// # エラー
    ///
    /// `EngineAnalyzer::start_engine` の失敗を、分類して返す。失敗した場合も、前の検討のセッションは解放する。
    pub async fn start_analysis_engine(
        &self,
        engine_path: String,
        input: StartInput,
        request: Request,
    ) -> Result<StartOutcome, StartFailure> {
        log::info!(target: LOGT, "start_analysis_engine: start");
        if self.analyzer.is_superseded(request).await {
            log::info!(target: LOGT, "start_analysis_engine: superseded");
            return Err(start_failure::classify(&superseded_request(), false));
        }
        {
            let _turn = self.search_turn.lock().await;
            if let Err(message) = self.stop_all_sessions("start_analysis_engine").await {
                log::warn!(target: LOGT, "start_analysis_engine: could not stop: {message}");
            }
        }
        self.close_leftover_session("start_analysis_engine").await;

        let started = self
            .analyzer
            .start_engine(&engine_path, &input, request)
            .await;
        match started {
            Ok(outcome) => {
                log::info!(
                    target: LOGT,
                    "start_analysis_engine: ok ({} warning(s))",
                    outcome.warnings.len()
                );
                self.watch_engine_end(request).await;
                Ok(outcome)
            }
            Err(e) => {
                let failure =
                    start_failure::describe(&e, &engine_path, input.eval_path.as_deref()).await;
                if failure.kind == StartFailureKind::Cancelled {
                    log::info!(target: LOGT, "start_analysis_engine: cancelled: {}", failure.message);
                } else {
                    log::error!(
                        target: LOGT,
                        "start_analysis_engine: failed: {:?}: {}",
                        failure.kind,
                        failure.message
                    );
                }
                Err(failure)
            }
        }
    }

    async fn watch_engine_end(&self, request: Request) {
        let Some(ended) = self.analyzer.watch_held_end().await else {
            return;
        };
        let events = Arc::clone(&self.events);
        tokio::spawn(async move {
            let Some((end, watch)) = ended.await else {
                return;
            };
            match end {
                EngineEnd::Exited => {
                    log::warn!(target: LOGT, "engine exited on its own request={request}");
                    Self::emit_to(
                        &events,
                        AnalysisEvent::EngineExited(EngineExited {
                            request,
                            last_output: watch.final_output().await,
                        }),
                    )
                    .await;
                }
                EngineEnd::Stalled => {
                    log::warn!(target: LOGT, "engine stopped reading stdin request={request}");
                    let unresponsive = EngineUnresponsive {
                        request,
                        reason: UnresponsiveReason::Unwritable,
                        last_output: watch.final_output().await,
                    };
                    Self::emit_to(&events, AnalysisEvent::EngineUnresponsive(unresponsive)).await;
                }
                EngineEnd::Requested => {}
            }
        });
    }

    async fn refill(&self, refill: Refill) {
        let request = refill.request;
        match self.analyzer.refill(refill).await {
            Ok(_) => {
                log::info!(target: LOGT, "refill: ok request={request}");
                self.watch_engine_end(request).await;
            }
            Err(EngineError::Cancelled(_)) => {
                log::info!(target: LOGT, "refill: replaced by a newer request");
            }
            Err(e) => {
                log::error!(target: LOGT, "refill: could not start another engine: {e}");
                Self::emit_to(
                    &self.events,
                    AnalysisEvent::EngineExited(EngineExited {
                        request,
                        last_output: None,
                    }),
                )
                .await;
            }
        }
    }

    /// 検討を停止して、検討のエンジンの使用を終了する。`request` が処理済みの番号より小さい場合は、何もしないで `Ok` を
    /// 返す。
    pub async fn shutdown_engine(&self, request: Request) -> Result<(), String> {
        log::info!(target: LOGT, "shutdown_engine: start");
        if self.analyzer.is_superseded(request).await {
            log::info!(target: LOGT, "shutdown_engine: superseded");
            return Ok(());
        }

        let _turn = self.search_turn.lock().await;

        if let Err(e) = self.stop_all_sessions("shutdown").await {
            log::warn!(
                target: LOGT,
                "shutdown_engine: could not stop sessions, continuing: {e}"
            );
        }

        match self.analyzer.shutdown(request).await {
            Ok(_) => {
                log::info!(target: LOGT, "shutdown_engine: ok");
                Ok(())
            }
            Err(e) => {
                log::error!(target: LOGT, "shutdown_engine: failed: {:?}", e);
                Err(format!("Engine shutdown failed: {e}"))
            }
        }
    }

    /// 検討の探索を停止して、詰み探索を開始する。検討のエンジンは終了させない。戻り値は、探索の識別子である。
    ///
    /// # エラー
    ///
    /// 検討のエンジンが `stop` に `bestmove` を返さない場合は `MateStartFailure::AnalysisUnresponsive` を返して、詰将棋
    /// エンジンを起動しない。その他は `MateSearcher::start` のエラーを返す。
    pub async fn start_mate_search(
        &self,
        engine_path: &str,
        input: &StartInput,
        position: String,
        limit_ms: Option<u64>,
    ) -> Result<String, MateStartFailure> {
        let reservation = {
            let _turn = self.search_turn.lock().await;
            let reservation = self.mate.reserve().await;
            match self.stop_all_sessions("mate-search").await {
                Ok(StopOutcome::Stopped) => reservation,
                Ok(StopOutcome::Unanswered) => return Err(MateStartFailure::AnalysisUnresponsive),
                Err(message) => return Err(MateStartFailure::Refused { message }),
            }
        };
        self.mate
            .start(
                reservation,
                engine_path,
                input,
                position,
                limit_ms.map(Duration::from_millis),
            )
            .await
    }

    /// 詰み探索を停止して、結論のイベントを送るまで待つ。開始の処理中の場合は、取り消す。
    pub async fn stop_mate_search(&self) {
        let _turn = self.search_turn.lock().await;
        self.mate.stop().await;
    }

    /// 実行中の検討と詰み探索を停止して、`position` の検討を開始する。エンジンの起動の処理中の場合は、完了を待つ。
    /// 戻り値は、セッションの識別子である。
    ///
    /// # エラー
    ///
    /// 検討のエンジンがない場合は `StartRefusalReason::NoEngine`、エンジンが `stop` に `bestmove` を返さない場合と、
    /// 書き込めない場合は `StartRefusalReason::Unreachable`、その他の場合は `StartRefusalReason::Refused` を返す。
    pub async fn start_analysis(&self, position: String) -> Result<String, StartRefusal> {
        let _turn = self.turn_with_engine().await?;
        match self.stop_all_sessions("start_analysis").await {
            Ok(StopOutcome::Stopped) => {}
            Ok(StopOutcome::Unanswered) => {
                return Err(StartRefusal::new(
                    StartRefusalReason::Unreachable,
                    "the engine has not answered stop yet",
                ))
            }
            Err(message) => return Err(StartRefusal::new(StartRefusalReason::Refused, message)),
        }
        self.analyzer.set_position(&position).await.map_err(|e| {
            StartRefusal::new(
                StartRefusalReason::Refused,
                format!("Position setting failed: {e}"),
            )
        })?;
        self.start_session_in_turn().await
    }

    async fn turn_with_engine(&self) -> Result<tokio::sync::MutexGuard<'_, ()>, StartRefusal> {
        loop {
            self.analyzer.wait_started().await;
            let turn = self.search_turn.lock().await;
            match self.analyzer.readiness().await {
                Readiness::Loaded => return Ok(turn),
                Readiness::Starting => {}
                Readiness::Absent => {
                    return Err(StartRefusal::new(
                        StartRefusalReason::NoEngine,
                        "the analysis engine is not running",
                    ))
                }
            }
        }
    }

    async fn start_session_in_turn(&self) -> Result<String, StartRefusal> {
        self.mate.stop().await;

        log::debug!(target: LOGT, "start_analysis: requested");
        let stream = self.analyzer.start_session().await?;
        let session_id = stream.session_id().to_string();
        log::info!(target: LOGT, "start_analysis: ok session_id={session_id}");

        let events = Arc::clone(&self.events);
        tokio::spawn(Self::forward_results_to_ui(events, stream));
        Ok(session_id)
    }

    async fn forward_results_to_ui(
        events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
        mut stream: SessionStream,
    ) {
        while let Some(item) = stream.next().await {
            let event = match item {
                SessionItem::Update(update) => AnalysisEvent::Update(update),
                SessionItem::Complete(update) => AnalysisEvent::Complete(update),
            };
            Self::emit_to(&events, event).await;
        }
        log::debug!(
            target: LOGT,
            "forward_results: ended session_id={}",
            stream.session_id()
        );
    }

    async fn report_stop(&self, outcome: StopOutcome, request: Request) {
        if outcome != StopOutcome::Unanswered {
            return;
        }
        let unresponsive = EngineUnresponsive {
            request,
            reason: UnresponsiveReason::NoAnswer,
            last_output: self.analyzer.recent_output().await,
        };
        Self::emit_to(
            &self.events,
            AnalysisEvent::EngineUnresponsive(unresponsive),
        )
        .await;

        let answered = self.analyzer.watch_answered();
        let events = Arc::clone(&self.events);
        tokio::spawn(async move {
            answered.await;
            log::info!(target: LOGT, "engine answered stop late request={request}");
            Self::emit_to(
                &events,
                AnalysisEvent::EngineAnswered(EngineAnswered { request }),
            )
            .await;
        });
    }

    async fn emit_to(events: &RwLock<Arc<dyn AnalysisEventSink>>, event: AnalysisEvent) {
        let sink = Arc::clone(&*events.read().await);
        sink.emit(event);
    }

    /// 検討を停止する。`session_id` が `None` の場合は、実行中のセッションを停止する。`by` は、停止した処理の名前で、
    /// ログだけに使用する。
    ///
    /// セッションがない場合と、エンジンがない場合は、`Ok` を返す。
    ///
    /// # エラー
    ///
    /// `session_id` と異なるセッションが実行中の場合は、停止しないで返す。
    pub async fn stop_analysis(
        &self,
        session_id: Option<String>,
        by: Option<String>,
    ) -> Result<StopOutcome, String> {
        let by = by.as_deref().unwrap_or("unnamed");
        let _turn = self.search_turn.lock().await;

        if let Some(id) = session_id {
            self.stop_session(&id, by).await
        } else {
            self.stop_all_sessions(by).await
        }
    }

    async fn stop_session(&self, session_id: &str, by: &str) -> Result<StopOutcome, String> {
        log::info!(target: LOGT, "{}", stop_start_line(session_id, by));

        match self.analyzer.close_session(session_id).await {
            SessionEnd::Ended => {}
            SessionEnd::AlreadyGone => {
                log::debug!(
                    target: LOGT,
                    "stop_session: already gone id='{}'",
                    shown(session_id, MAX_SUMMARY_LEN)
                );
            }
            SessionEnd::NotRunning => {
                log::warn!(
                    target: LOGT,
                    "stop_session: not the running one id='{}'",
                    shown(session_id, MAX_SUMMARY_LEN)
                );
                return Err(format!(
                    "unknown analysis session: {}",
                    shown(session_id, MAX_SUMMARY_LEN)
                ));
            }
        }

        let request = self.analyzer.started_by().await;
        let outcome = self.analyzer.stop_search().await.map_err(|e| {
            log::error!(target: LOGT, "stop_session: analyzer stop failed: {e}");
            format!("Failed to stop analysis: {e}")
        })?;
        self.report_stop(outcome, request).await;

        log::info!(
            target: LOGT,
            "stop_session: {outcome:?} session_id='{}'",
            shown(session_id, MAX_SUMMARY_LEN)
        );
        Ok(outcome)
    }

    async fn stop_all_sessions(&self, by: &str) -> Result<StopOutcome, String> {
        log::info!(target: LOGT, "stop_all_sessions: start by={by}");

        let cleared: Vec<String> = self
            .analyzer
            .close_running_session()
            .await
            .into_iter()
            .collect();
        log::info!(
            target: LOGT,
            "stop_all_sessions: by={} cleared {} session(s) {:?}",
            by,
            cleared.len(),
            cleared
        );

        let request = self.analyzer.started_by().await;
        let outcome = self.analyzer.stop_search().await.map_err(|e| {
            log::error!(
                target: LOGT,
                "stop_all_sessions: by={} analyzer stop failed: {:?}",
                by,
                e
            );
            format!("Failed to stop all analysis: {e}")
        })?;
        self.report_stop(outcome, request).await;

        log::info!(target: LOGT, "stop_all_sessions: {outcome:?} by={by}");
        Ok(outcome)
    }
}

impl Lender for AnalysisCoordinator {
    fn lend<'a>(
        self: Arc<Self>,
        origin: &'a Origin,
        fits: &'a (dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Pin<Box<dyn Future<Output = Option<Parked>> + Send + 'a>> {
        Box::pin(async move {
            let (parked, refill) = {
                let Ok(_turn) = self.search_turn.try_lock() else {
                    return None;
                };
                self.analyzer.lend_idle(origin, fits).await?
            };
            let coordinator = Arc::clone(&self);
            tokio::spawn(async move { coordinator.refill(refill).await });
            Some(parked)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::logging::LOG_FILE_BUDGET;
    use crate::engine::protocol::machine::HIRATE;

    fn coordinator() -> AnalysisCoordinator {
        let registry = Arc::new(EngineRegistry::new());
        AnalysisCoordinator::new(Arc::clone(&registry), Arc::new(EnginePool::new(registry)))
    }

    #[tokio::test]
    async fn a_second_analysis_is_refused_while_one_holds_the_seat() {
        let coordinator = coordinator();

        let first = coordinator.analyzer.open_session().await;
        assert!(first.is_ok());

        let second = coordinator.analyzer.open_session().await;
        assert!(second.is_err(), "既に走っているのに2本目を登録できている");
    }

    #[tokio::test]
    async fn releasing_the_seat_lets_the_next_analysis_in() {
        let coordinator = coordinator();

        let id = coordinator.analyzer.open_session().await.unwrap();
        coordinator.analyzer.close_session(&id).await;

        assert!(
            coordinator.analyzer.open_session().await.is_ok(),
            "返したのに次が取れない"
        );
    }

    #[tokio::test]
    async fn the_release_point_cannot_rotate_the_log_or_forge_a_line() {
        const SHARE: u128 = 50;

        let heavy = "\u{10ffff}".repeat(LOG_FILE_BUDGET as usize / 4);
        let forged = "unmount\n[ERROR] forged";

        for raw in [heavy.as_str(), forged] {
            for line in [stop_start_line(raw, "unmount"), stop_start_line("s1", raw)] {
                assert!(
                    !line.contains('\n'),
                    "改行が通っている。偽のログ行を1本作れる: {line:.40}"
                );
                assert!(
                    line.len() as u128 * SHARE <= LOG_FILE_BUDGET,
                    "1回の停止が予算の1/{SHARE} を超える（{} バイト）",
                    line.len()
                );
            }
        }

        let real = crate::engine::analysis::analyzer::new_session_id();
        assert!(
            !stop_start_line(&real, "unmount").contains('…'),
            "実在する session_id が切れている: {real}"
        );
    }

    #[tokio::test]
    async fn starting_the_engine_drops_a_seat_that_outlived_the_screen() {
        let coordinator = coordinator();

        let stale = coordinator.analyzer.open_session().await.unwrap();
        assert!(!stale.is_empty());

        let _ = coordinator
            .start_analysis_engine("/nonexistent/engine".to_string(), StartInput::default(), 1)
            .await;

        assert!(
            coordinator.analyzer.open_session().await.is_ok(),
            "起こし直したのに、画面より長生きしたセッションが残っている"
        );
    }

    #[tokio::test]
    async fn stopping_a_session_that_is_already_gone_succeeds() {
        let coordinator = coordinator();

        let id = coordinator.analyzer.open_session().await.unwrap();
        coordinator.analyzer.close_session(&id).await;

        assert!(
            coordinator.stop_session(&id, "test").await.is_ok(),
            "もう無いセッションの停止が失敗している。再開の経路が catch に落ちる"
        );
    }

    #[tokio::test]
    async fn stopping_the_running_session_by_name_frees_the_seat() {
        let coordinator = coordinator();

        let id = coordinator.analyzer.open_session().await.unwrap();
        assert!(coordinator.stop_session(&id, "test").await.is_ok());

        assert!(
            coordinator.analyzer.open_session().await.is_ok(),
            "止めたセッションが残り、次の検討が断られている"
        );
    }

    #[tokio::test]
    async fn stopping_an_unknown_session_does_not_touch_the_running_one() {
        let coordinator = coordinator();
        let mine = coordinator.analyzer.open_session().await.unwrap();

        let refused = coordinator.stop_session("someone-elses-id", "test").await;
        assert!(refused.is_err(), "知らない ID が成功している");

        assert!(
            coordinator.analyzer.open_session().await.is_err(),
            "知らない ID で走っているセッションが消えてしまった"
        );
        coordinator.analyzer.close_session(&mine).await;
    }

    #[tokio::test]
    async fn stopping_without_naming_a_session_empties_the_seat() {
        let coordinator = coordinator();

        coordinator.analyzer.open_session().await.unwrap();

        assert!(
            coordinator.stop_analysis(None, None).await.is_ok(),
            "エンジンが居ないときの停止が失敗している"
        );
        assert!(
            coordinator.analyzer.open_session().await.is_ok(),
            "指さない停止の後もセッションが埋まったまま"
        );
    }

    #[tokio::test]
    async fn stopping_by_a_stale_name_does_not_touch_the_running_one() {
        let coordinator = coordinator();
        let mine = coordinator.analyzer.open_session().await.unwrap();

        let refused = coordinator
            .stop_analysis(Some("someone-elses-id".to_string()), None)
            .await;
        assert!(refused.is_err(), "知らない ID が成功している");

        assert!(
            coordinator.analyzer.open_session().await.is_err(),
            "知らない ID で走っているセッションが消えてしまった"
        );
        coordinator.analyzer.close_session(&mine).await;
    }

    #[cfg(unix)]
    mod endings {
        use super::*;
        use crate::engine::pool::Role;
        use crate::engine::registry::script::place_script;
        use std::sync::Mutex;
        use std::time::Instant;
        use tokio_util::sync::CancellationToken;

        #[derive(Default)]
        struct Recorded(Mutex<Vec<AnalysisEvent>>);

        impl AnalysisEventSink for Recorded {
            fn emit(&self, event: AnalysisEvent) {
                self.0.lock().expect("記録").push(event);
            }
        }

        impl Recorded {
            fn completes(&self) -> usize {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter(|e| matches!(e, AnalysisEvent::Complete(_)))
                    .count()
            }

            fn exits(&self) -> Vec<EngineExited> {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter_map(|e| match e {
                        AnalysisEvent::EngineExited(exited) => Some(exited.clone()),
                        _ => None,
                    })
                    .collect()
            }

            fn unresponsive(&self) -> Vec<EngineUnresponsive> {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter_map(|e| match e {
                        AnalysisEvent::EngineUnresponsive(u) => Some(u.clone()),
                        _ => None,
                    })
                    .collect()
            }

            fn answered(&self) -> Vec<EngineAnswered> {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter_map(|e| match e {
                        AnalysisEvent::EngineAnswered(a) => Some(a.clone()),
                        _ => None,
                    })
                    .collect()
            }

            fn updates(&self) -> usize {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter(|e| matches!(e, AnalysisEvent::Update(_)))
                    .count()
            }
        }

        fn script(on_go: &str, on_position: &str) -> String {
            script_with(on_go, on_position, "echo 'bestmove 7g7f'", "exit 0")
        }

        fn script_with(on_go: &str, on_position: &str, on_stop: &str, on_quit: &str) -> String {
            format!(
                r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok ;;
    position*) {on_position} ;;
    go*) echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'; {on_go} ;;
    stop) {on_stop} ;;
    quit) {on_quit} ;;
  esac
done"#
            )
        }

        async fn started(
            name: &str,
            on_go: &str,
            on_position: &str,
            request: Request,
        ) -> (AnalysisCoordinator, Arc<Recorded>, std::path::PathBuf) {
            started_as(name, &script(on_go, on_position), request).await
        }

        async fn started_as(
            name: &str,
            body: &str,
            request: Request,
        ) -> (AnalysisCoordinator, Arc<Recorded>, std::path::PathBuf) {
            let dir = test_support::dir::temp_dir(name);
            let path = place_script(&dir, "engine.sh", body).await;
            let coordinator = coordinator();
            let recorded = Arc::new(Recorded::default());
            coordinator.set_events(Arc::clone(&recorded) as _).await;
            coordinator
                .start_analysis_engine(
                    path.to_str().expect("パス").to_string(),
                    StartInput::default(),
                    request,
                )
                .await
                .expect("起動できる");
            (coordinator, recorded, dir)
        }

        async fn wait_until(what: &str, condition: impl Fn() -> bool) {
            for _ in 0..500 {
                if condition() {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("上限内に起きない: {what}");
        }

        const QUIET: Duration = Duration::from_millis(300);

        async fn lending(
            name: &str,
            body: &str,
        ) -> (
            Arc<AnalysisCoordinator>,
            Arc<EnginePool>,
            Arc<Recorded>,
            std::path::PathBuf,
            String,
        ) {
            let dir = test_support::dir::temp_dir(name);
            let path = place_script(&dir, "engine.sh", body).await;
            let path = path.to_str().expect("パス").to_string();
            let registry = Arc::new(EngineRegistry::new());
            let pool = Arc::new(EnginePool::new(Arc::clone(&registry)));
            let coordinator = Arc::new(AnalysisCoordinator::new(registry, Arc::clone(&pool)));
            let lender: Arc<dyn Lender> = Arc::clone(&coordinator) as Arc<dyn Lender>;
            pool.set_lender(Arc::downgrade(&lender));
            let recorded = Arc::new(Recorded::default());
            coordinator.set_events(Arc::clone(&recorded) as _).await;
            coordinator
                .start_analysis_engine(path.clone(), StartInput::default(), 1)
                .await
                .expect("起動できる");
            (coordinator, pool, recorded, dir, path)
        }

        async fn game_origin(path: &str) -> Origin {
            Origin::read(path, None, None, None, Duration::from_secs(1)).await
        }

        async fn held(coordinator: &AnalysisCoordinator) -> Option<String> {
            coordinator.analyzer.held_id().await
        }

        fn ends_at_second_ready() -> String {
            script_with(":", ":", "echo 'bestmove 7g7f'", "exit 0").replace(
                "isready) echo readyok ;;",
                "isready) n=$((n+1)); if [ $n -ge 2 ]; then exit 3; fi; echo readyok ;;",
            )
        }

        #[tokio::test]
        async fn an_idle_analysis_engine_is_lent_to_a_game_and_another_is_started() {
            let (coordinator, pool, recorded, dir, path) =
                lending("coordinator-lend", &ends_at_second_ready()).await;
            let first = held(&coordinator).await.expect("載っている");

            let lent = pool
                .take(Role::Game, &game_origin(&path).await, |_| true)
                .await
                .expect("対局へ貸す");
            assert_eq!(lent.process.id, first);

            for _ in 0..500 {
                if held(&coordinator).await.is_some() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            let second = held(&coordinator)
                .await
                .expect("検討のエンジンを載せ直していない");
            assert_ne!(second, first, "貸したプロセスを検討にも残している");
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("載せ直したエンジンで読める");

            let _ = pool
                .refit(
                    lent,
                    Role::Game,
                    vec![],
                    Some(Instant::now() + Duration::from_secs(2)),
                    &CancellationToken::new(),
                )
                .await;
            tokio::time::sleep(QUIET).await;
            assert!(
                recorded.exits().is_empty(),
                "対局へ貸したプロセスの終わりを、検討のエンジンの終わりとして知らせた"
            );
            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_searching_or_unfit_analysis_engine_is_not_lent() {
            let (coordinator, pool, _recorded, dir, path) =
                lending("coordinator-lend-busy", &script(":", ":")).await;
            let first = held(&coordinator).await.expect("載っている");
            let origin = game_origin(&path).await;

            assert!(
                pool.take(Role::Game, &origin, |_| false).await.is_none(),
                "重い値の合わないプロセスを貸した"
            );
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            assert!(
                pool.take(Role::Game, &origin, |_| true).await.is_none(),
                "検討中のプロセスを貸した"
            );
            assert!(
                coordinator
                    .analyzer
                    .lend_idle(&origin, &|_| true)
                    .await
                    .is_none(),
                "探索中のプロセスを貸した（セッションを空けても探索は止まらない）"
            );
            assert_eq!(held(&coordinator).await, Some(first.clone()));

            coordinator.stop_analysis(None, None).await.expect("止まる");
            let lent = pool
                .take(Role::Game, &origin, |_| true)
                .await
                .expect("止めた後は貸す");
            assert_eq!(lent.process.id, first);
            pool.registry().shutdown(&lent.process.id).await;
            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_analysis_engine_with_a_session_is_not_lent() {
            let (coordinator, pool, _recorded, dir, path) =
                lending("coordinator-lend-session", &script(":", ":")).await;
            let origin = game_origin(&path).await;
            let session = coordinator.analyzer.open_session().await.expect("取れる");

            assert!(
                pool.take(Role::Game, &origin, |_| true).await.is_none(),
                "セッションのあるエンジンを貸した"
            );

            coordinator.analyzer.close_session(&session).await;
            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_start_during_the_refill_waits_for_it() {
            let body = script(":", ":").replace(
                "isready) echo readyok ;;",
                "isready) if [ -f started ]; then sleep 1; fi; touch started; echo readyok ;;",
            );
            let (coordinator, _pool, _recorded, dir, path) =
                lending("coordinator-lend-wait", &body).await;
            let origin = game_origin(&path).await;

            let turn = coordinator.search_turn.lock().await;
            let starting = tokio::spawn({
                let coordinator = Arc::clone(&coordinator);
                async move { coordinator.start_analysis(HIRATE.to_string()).await }
            });
            tokio::time::sleep(Duration::from_millis(100)).await;
            let (_lent, refill) = coordinator
                .analyzer
                .lend_idle(&origin, &|_| true)
                .await
                .expect("対局へ貸す");
            tokio::spawn({
                let coordinator = Arc::clone(&coordinator);
                async move { coordinator.refill(refill).await }
            });
            drop(turn);

            starting
                .await
                .expect("返る")
                .expect("載せ直しを待たずに断った");
            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_failed_refill_is_reported_as_the_engine_ending() {
            let body = format!(
                "if [ -f started ]; then exit 3; fi\ntouch started\n{}",
                script(":", ":")
            );
            let (coordinator, pool, recorded, dir, path) =
                lending("coordinator-lend-fail", &body).await;
            pool.take(Role::Game, &game_origin(&path).await, |_| true)
                .await
                .expect("対局へ貸す");

            wait_until("終わりを知らせる", || !recorded.exits().is_empty()).await;
            assert_eq!(recorded.exits()[0].request, 1);
            let refused = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect_err("エンジンが無いのに始めた");
            assert_eq!(refused.reason, StartRefusalReason::NoEngine);
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_start_with_a_position_supersedes_the_running_analysis() {
            let (coordinator, _recorded, dir) = started("coordinator-supersede", ":", ":", 1).await;

            let first = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let second = coordinator
                .start_analysis(format!("{HIRATE} moves 7g7f"))
                .await
                .expect("前の検討を止めて始まる");

            assert_ne!(first, second);
            let held = coordinator.analyzer.active_session().await;
            assert_eq!(held, Some(second), "前のセッションが残っている");
            let next_line = format!("position sfen {HIRATE} moves 7g7f");
            let seen = || std::fs::read_to_string(dir.join("seen.log")).unwrap_or_default();
            wait_until("次の局面の行", || {
                seen().lines().any(|l| l == next_line)
            })
            .await;
            let seen = seen();
            let lines: Vec<&str> = seen.lines().collect();
            let stop = lines
                .iter()
                .position(|l| *l == "stop")
                .expect("stop を書いた");
            let next = lines
                .iter()
                .position(|l| *l == next_line)
                .unwrap_or_else(|| panic!("次の局面を書いていない: {lines:?}"));
            assert!(stop < next, "止める前に次の局面を書いた: {lines:?}");

            coordinator.shutdown_engine(2).await.expect("外せる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_light_value_change_during_analysis_keeps_the_engine() {
            let (coordinator, _recorded, dir) =
                started("coordinator-light-change", ":", ":", 1).await;
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let before = coordinator.analyzer.process_ids().await;

            let threads = StartInput {
                values: vec![SetOptionValue {
                    name: "Threads".to_string(),
                    value: "2".to_string(),
                }],
                ..StartInput::default()
            };
            let path = dir.join("engine.sh").to_string_lossy().into_owned();
            coordinator
                .start_analysis_engine(path, threads, 2)
                .await
                .expect("起動できる");

            assert_eq!(
                coordinator.analyzer.process_ids().await,
                before,
                "探索中のプロセスを落として起こし直した"
            );
            coordinator.shutdown_engine(3).await.expect("外せる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_start_without_an_engine_is_refused_as_no_engine() {
            let refusal = coordinator()
                .start_analysis(HIRATE.to_string())
                .await
                .expect_err("エンジンが無い");
            assert_eq!(refusal.reason, StartRefusalReason::NoEngine, "{refusal:?}");
        }

        #[tokio::test]
        async fn a_start_waits_for_the_engine_being_started() {
            let dir = test_support::dir::temp_dir("coordinator-wait-start");
            let body = script(":", ":").replace(
                "isready) echo readyok ;;",
                "isready) sleep 1; echo readyok ;;",
            );
            let path = place_script(&dir, "engine.sh", &body).await;
            let coordinator = Arc::new(coordinator());
            let starting = {
                let coordinator = Arc::clone(&coordinator);
                let path = path.to_str().expect("パス").to_string();
                tokio::spawn(async move {
                    coordinator
                        .start_analysis_engine(path, StartInput::default(), 1)
                        .await
                })
            };
            wait_until("起動が始まる", || dir.join("seen.log").exists()).await;

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("起動を待ってから始まる");

            starting.await.expect("タスク").expect("起動できる");
            coordinator.shutdown_engine(2).await.expect("外せる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_search_the_engine_ended_itself_is_reported_and_frees_the_seat() {
            let (coordinator, recorded, dir) =
                started("coordinator-self-finish", "echo 'bestmove 7g7f'", ":", 1).await;

            let id = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            wait_until("完了の知らせ", || recorded.completes() == 1).await;

            let events = recorded.0.lock().expect("記録").clone();
            let complete = events.iter().find_map(|e| match e {
                AnalysisEvent::Complete(update) => Some(update.clone()),
                _ => None,
            });
            let complete = complete.expect("完了が記録されている");
            assert_eq!(complete.session_id, id, "どのセッションの完了かが読めない");
            assert_eq!(
                complete.result.candidates.len(),
                1,
                "最後の結果が載っていない"
            );
            assert!(
                coordinator.analyzer.open_session().await.is_ok(),
                "完了したのにセッションが残っている"
            );

            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_burst_of_info_lines_is_sent_paced_and_the_last_is_not_held() {
            const LINES: u32 = 500;
            let burst = format!(
                r#"i=2; while [ $i -le {LINES} ]; do echo "info depth $i multipv 1 score cp $i pv 7g7f"; echo "info nps $i"; i=$((i+1)); done"#
            );
            let (coordinator, recorded, dir) = started("coordinator-paced", &burst, ":", 1).await;

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let last_depth = || {
                let events = recorded.0.lock().expect("記録");
                events.iter().rev().find_map(|e| match e {
                    AnalysisEvent::Update(u) => u.result.candidates.first().and_then(|c| c.depth),
                    _ => None,
                })
            };
            wait_until("最後の行の更新", || last_depth() == Some(LINES)).await;

            let sent = recorded.updates();
            eprintln!("updates sent for {LINES} info lines: {sent}");
            assert!(sent < (LINES / 10) as usize, "間引いていない: {sent} 回");

            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        struct SeatAtComplete {
            sessions: Arc<RwLock<Option<String>>>,
            empty: Mutex<Option<bool>>,
        }

        impl AnalysisEventSink for SeatAtComplete {
            fn emit(&self, event: AnalysisEvent) {
                if matches!(event, AnalysisEvent::Complete(_)) {
                    let sessions = self
                        .sessions
                        .try_read()
                        .expect("セッションのロックを握ったまま流した");
                    *self.empty.lock().expect("記録") = Some(sessions.is_none());
                }
            }
        }

        #[tokio::test]
        async fn the_seat_is_free_by_the_time_the_completion_is_told() {
            let (coordinator, _, dir) =
                started("coordinator-complete-order", "echo 'bestmove 7g7f'", ":", 1).await;
            let sink = Arc::new(SeatAtComplete {
                sessions: coordinator.analyzer.session_lock(),
                empty: Mutex::new(None),
            });
            coordinator.set_events(Arc::clone(&sink) as _).await;

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            wait_until("完了の知らせ", || {
                sink.empty.lock().expect("記録").is_some()
            })
            .await;

            assert_eq!(*sink.empty.lock().expect("記録"), Some(true));
            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn the_answer_to_a_stop_is_not_a_completion() {
            let (coordinator, recorded, dir) =
                started("coordinator-stop-answer", ":", ":", 1).await;

            let id = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            wait_until("途中経過", || recorded.updates() >= 1).await;
            coordinator
                .stop_analysis(Some(id), None)
                .await
                .expect("止まる");

            tokio::time::sleep(QUIET).await;
            assert_eq!(recorded.completes(), 0, "`stop` の答えを完了と読んでいる");

            coordinator.shutdown_engine(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_that_exits_during_a_search_is_reported_with_its_start() {
            let (coordinator, recorded, dir) =
                started("coordinator-exit-search", "exit 1", ":", 7).await;

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            wait_until("終了の知らせ", || !recorded.exits().is_empty()).await;

            let exits = recorded.exits();
            assert_eq!(exits.len(), 1);
            assert_eq!(exits[0].request, 7);
            assert!(
                exits[0]
                    .last_output
                    .as_deref()
                    .is_some_and(|o| o.contains("info depth 1")),
                "最後の出力が載っていない: {exits:?}"
            );
            assert_eq!(recorded.completes(), 0, "終了を完了と読んでいる");
            for _ in 0..500 {
                if coordinator.analyzer.active_session().await.is_none() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert!(
                coordinator.analyzer.active_session().await.is_none(),
                "終わったエンジンのセッションが残っている"
            );

            coordinator.shutdown_engine(8).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_that_exits_while_idle_is_reported() {
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok; (sleep 1; kill -9 $$) & ;;
  esac
done"#;
            let (coordinator, recorded, dir) = started_as("coordinator-exit-idle", body, 3).await;

            wait_until("終了の知らせ", || !recorded.exits().is_empty()).await;
            assert_eq!(recorded.exits()[0].request, 3);

            coordinator.shutdown_engine(4).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_we_shut_down_is_not_reported() {
            let (coordinator, recorded, dir) = started("coordinator-shutdown", ":", ":", 1).await;

            coordinator.shutdown_engine(2).await.expect("落とせる");
            tokio::time::sleep(QUIET).await;

            assert!(
                recorded.exits().is_empty(),
                "こちらが落としたのに終了を知らせている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        const SILENT: (&str, &str) = (":", ":");

        fn seen(dir: &std::path::Path) -> String {
            std::fs::read_to_string(dir.join("seen.log")).expect("台本の記録")
        }

        #[tokio::test]
        async fn an_engine_that_does_not_answer_stop_gets_no_next_position() {
            let body = script_with(":", ":", SILENT.0, SILENT.1);
            let (coordinator, recorded, dir) = started_as("coordinator-no-answer", &body, 5).await;

            let id = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let outcome = coordinator.stop_analysis(Some(id), None).await;
            assert_eq!(outcome, Ok(StopOutcome::Unanswered));
            let unresponsive = recorded.unresponsive();
            assert_eq!(unresponsive.len(), 1);
            assert_eq!(unresponsive[0].request, 5);
            assert_eq!(unresponsive[0].reason, UnresponsiveReason::NoAnswer);
            assert!(
                unresponsive[0]
                    .last_output
                    .as_deref()
                    .is_some_and(|o| o.contains("info depth 1")),
                "最後の出力が載っていない: {unresponsive:?}"
            );

            tokio::time::sleep(QUIET).await;
            assert!(
                coordinator
                    .start_analysis(HIRATE.to_string())
                    .await
                    .is_err(),
                "答えていないエンジンへ `go` を通している"
            );
            let lines = seen(&dir);
            assert_eq!(lines.matches("go").count(), 1, "`go` が重なった: {lines}");
            assert_eq!(
                lines.matches("position").count(),
                1,
                "次の局面が線に出た: {lines}"
            );

            let again = tokio::time::timeout(QUIET, coordinator.stop_analysis(None, None)).await;
            assert_eq!(again.expect("待ち直している"), Ok(StopOutcome::Unanswered));
            assert_eq!(seen(&dir).matches("stop").count(), 1);

            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_late_answer_lets_the_next_position_through() {
            let body = script_with(":", ":", "(sleep 4; echo 'bestmove 7g7f') &", "exit 0");
            let (coordinator, recorded, dir) =
                started_as("coordinator-late-answer", &body, 5).await;

            let id = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            assert_eq!(
                coordinator.stop_analysis(Some(id), None).await,
                Ok(StopOutcome::Unanswered)
            );
            wait_until("遅れた答えの知らせ", || {
                !recorded.answered().is_empty()
            })
            .await;

            assert_eq!(recorded.answered(), vec![EngineAnswered { request: 5 }]);
            assert_eq!(recorded.completes(), 0, "`stop` の答えを完了と読んでいる");
            assert!(
                coordinator.start_analysis(HIRATE.to_string()).await.is_ok(),
                "答えがあったのに次を読ませない"
            );

            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn restarting_an_unresponsive_engine_kills_it_without_quit() {
            let body = script_with(":", ":", SILENT.0, SILENT.1);
            let (coordinator, _, dir) = started_as("coordinator-restart-silent", &body, 5).await;
            let id = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let path = dir.join("engine.sh");
            let _ = coordinator.stop_analysis(Some(id), None).await;

            coordinator
                .start_analysis_engine(
                    path.to_str().expect("パス").to_string(),
                    StartInput::default(),
                    6,
                )
                .await
                .expect("起動し直せる");

            assert!(
                !seen(&dir).contains("quit"),
                "答えないエンジンへ `quit` を送っている"
            );
            assert!(
                coordinator.start_analysis(HIRATE.to_string()).await.is_ok(),
                "新しいプロセスに前のフラグが残っている"
            );

            coordinator.shutdown_engine(7).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn shutting_down_during_a_silent_search_ends_the_engine() {
            let body = script_with(":", ":", SILENT.0, SILENT.1);
            let (coordinator, _, dir) = started_as("coordinator-shutdown-silent", &body, 5).await;
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");

            coordinator.shutdown_engine(6).await.expect("落とせる");

            let lines = seen(&dir);
            assert!(lines.contains("stop"), "止めずに落としている: {lines}");
            assert!(!lines.contains("quit"), "`quit` を送っている: {lines}");
            assert!(
                coordinator.analyzer.watch_held_end().await.is_none(),
                "プロセスが残っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_that_exits_on_stop_is_stopped() {
            let body = script_with(":", ":", "exit 0", "exit 0");
            let (coordinator, recorded, dir) =
                started_as("coordinator-exit-on-stop", &body, 5).await;

            let id = coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            assert_eq!(
                coordinator.stop_analysis(Some(id), None).await,
                Ok(StopOutcome::Stopped)
            );
            wait_until("終了の知らせ", || !recorded.exits().is_empty()).await;

            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_instant_bestmove_is_not_lost() {
            for attempt in 0..20 {
                let name = format!("coordinator-instant-{attempt}");
                let (coordinator, recorded, dir) =
                    started(&name, "echo 'bestmove 7g7f'", ":", 1).await;
                coordinator
                    .start_analysis(HIRATE.to_string())
                    .await
                    .expect("始まる");
                wait_until("完了の知らせ", || recorded.completes() == 1).await;
                coordinator.shutdown_engine(2).await.expect("落とせる");
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
        async fn a_start_and_a_stop_at_once_leave_no_search_without_a_seat() {
            for attempt in 0..12 {
                let name = format!("coordinator-overlap-{attempt}");
                let body = script_with(
                    "searching=1",
                    ":",
                    "[ -n \"$searching\" ] && echo 'bestmove 7g7f'; searching=",
                    "exit 0",
                );
                let (coordinator, _, dir) = started_as(&name, &body, 1).await;
                let coordinator = Arc::new(coordinator);

                let start = {
                    let coordinator = Arc::clone(&coordinator);
                    tokio::spawn(
                        async move { coordinator.start_analysis(HIRATE.to_string()).await },
                    )
                };
                let stop = {
                    let coordinator = Arc::clone(&coordinator);
                    tokio::spawn(async move { coordinator.stop_analysis(None, None).await })
                };
                let _ = start.await.expect("開始のタスク");
                let _ = stop.await.expect("停止のタスク");
                tokio::time::sleep(Duration::from_millis(30)).await;

                let lines = seen(&dir);
                let last_go = lines.rfind("go");
                let last_stop = lines.rfind("stop");
                if coordinator.analyzer.active_session().await.is_none() {
                    assert!(
                        last_go.is_none() || last_stop > last_go,
                        "セッションが無いのにエンジンが読み続ける: {lines}"
                    );
                }

                coordinator.shutdown_engine(2).await.expect("落とせる");
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        #[tokio::test]
        async fn an_engine_that_stops_reading_is_reported_as_unwritable() {
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok ;;
    usinewgame) sleep 30 ;;
  esac
done"#;
            let (coordinator, recorded, dir) = started_as("coordinator-unwritable", body, 5).await;

            let big = format!("{HIRATE} moves {}", "5i5h 5a5b 5h5i 5b5a ".repeat(100_000));
            assert!(coordinator.start_analysis(big).await.is_err());

            wait_until("書けない知らせ", || {
                !recorded.unresponsive().is_empty()
            })
            .await;
            let unresponsive = recorded.unresponsive();
            assert_eq!(unresponsive.len(), 1);
            assert_eq!(unresponsive[0].reason, UnresponsiveReason::Unwritable);

            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_position_during_a_search_goes_out_only_after_the_stop() {
            let (coordinator, _, dir) = started("coordinator-position-order", ":", ":", 1).await;

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let id = coordinator
                .start_analysis(format!("{HIRATE} moves 7g7f"))
                .await
                .expect("前の検討を止めて始まる");
            coordinator
                .stop_analysis(Some(id), None)
                .await
                .expect("止まる");
            wait_until("最後の stop が届く", || {
                seen(&dir).matches("stop").count() == 2
            })
            .await;

            let lines = seen(&dir);
            let wire: Vec<&str> = lines
                .lines()
                .filter(|l| l.starts_with("position") || l.starts_with("go") || *l == "stop")
                .collect();
            assert_eq!(
                wire,
                [
                    format!("position sfen {HIRATE}").as_str(),
                    "go infinite",
                    "stop",
                    format!("position sfen {HIRATE} moves 7g7f").as_str(),
                    "go infinite",
                    "stop"
                ],
                "線の順が違う"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_overtaken_start_does_not_erase_the_new_position() {
            let (coordinator, _, dir) = started("coordinator-start-overlap", ":", ":", 1).await;
            let coordinator = Arc::new(coordinator);
            let path = dir.join("engine.sh").to_str().expect("パス").to_string();

            let first = {
                let coordinator = Arc::clone(&coordinator);
                let path = path.clone();
                tokio::spawn(async move {
                    coordinator
                        .start_analysis_engine(path, StartInput::default(), 2)
                        .await
                })
            };
            tokio::time::sleep(Duration::from_millis(50)).await;
            coordinator
                .start_analysis_engine(path, StartInput::default(), 3)
                .await
                .expect("後の起動は通る");
            let _ = first.await.expect("前の起動のタスク");

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            wait_until("局面が線に出る", || {
                seen(&dir).contains(&format!("position sfen {HIRATE}"))
            })
            .await;

            coordinator.shutdown_engine(4).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_start_that_could_not_be_written_says_so() {
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok ;;
    usinewgame) sleep 30 ;;
  esac
done"#;
            let (coordinator, _, dir) = started_as("coordinator-start-unreachable", body, 5).await;
            let big = format!("{HIRATE} moves {}", "5i5h 5a5b 5h5i 5b5a ".repeat(100_000));

            let refused = coordinator.start_analysis(big).await;

            assert!(refused.is_err_and(|e| e.reason == StartRefusalReason::Unreachable));
            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        async fn mate_engine(name: &str) -> (String, std::path::PathBuf) {
            let dir = test_support::dir::temp_dir(name);
            let body = script_with(
                "echo 'info depth 1 multipv 1 score cp 1 pv 7g7f'",
                ":",
                "echo 'checkmate timeout'",
                "exit 0",
            );
            let path = place_script(&dir, "mate.sh", &body).await;
            (path.to_str().expect("パス").to_string(), dir)
        }

        fn mate_finished(recorded: &Recorded) -> Vec<MateConclusion> {
            let events = recorded.0.lock().expect("記録");
            events
                .iter()
                .filter_map(|e| match e {
                    AnalysisEvent::MateFinished(f) => Some(f.conclusion.clone()),
                    _ => None,
                })
                .collect()
        }

        #[tokio::test]
        async fn a_mate_search_stops_the_analysis_first_and_keeps_its_engine() {
            let (coordinator, _recorded, dir) =
                started("coordinator-mate-first", ":", ":", 5).await;
            let (mate, mate_dir) = mate_engine("coordinator-mate-first-engine").await;
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");

            coordinator
                .start_mate_search(&mate, &StartInput::default(), HIRATE.into(), None)
                .await
                .expect("詰み探索が始まる");

            assert!(seen(&dir).contains("stop"), "検討を中断していない");
            assert!(
                coordinator.analyzer.active_session().await.is_none(),
                "検討のセッションが残っている"
            );
            wait_until("go mate が届く", || {
                seen(&mate_dir).contains("go mate infinite")
            })
            .await;
            assert!(!seen(&dir).contains("quit"), "検討のエンジンを落とした");

            coordinator.stop_mate_search().await;
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("検討へ戻れる");
            assert_eq!(seen(&dir).matches("usi\n").count(), 1);
            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        #[tokio::test]
        async fn a_mate_search_is_not_started_when_the_analysis_does_not_answer_stop() {
            let body = script_with(":", ":", ":", "exit 0");
            let (coordinator, _recorded, dir) = started_as("coordinator-mate-deaf", &body, 5).await;
            let (mate, mate_dir) = mate_engine("coordinator-mate-deaf-engine").await;
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");

            let refused = coordinator
                .start_mate_search(&mate, &StartInput::default(), HIRATE.into(), None)
                .await;

            assert!(
                matches!(refused, Err(MateStartFailure::AnalysisUnresponsive)),
                "{refused:?}"
            );
            assert!(
                !mate_dir.join("seen.log").exists(),
                "詰将棋エンジンを起こしている"
            );
            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        #[tokio::test]
        async fn starting_the_analysis_ends_the_mate_search_first() {
            let (coordinator, recorded, dir) = started("coordinator-mate-back", ":", ":", 5).await;
            let (mate, mate_dir) = mate_engine("coordinator-mate-back-engine").await;
            coordinator
                .start_mate_search(&mate, &StartInput::default(), HIRATE.into(), None)
                .await
                .expect("詰み探索が始まる");
            assert!(mate_finished(&recorded).is_empty());

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");

            assert_eq!(mate_finished(&recorded), [MateConclusion::Cancelled]);
            wait_until("検討の go が届く", || {
                seen(&dir).contains("go infinite")
            })
            .await;
            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        #[tokio::test]
        async fn the_analysis_go_comes_after_the_end_of_the_mate_search() {
            struct AtEnd {
                dir: std::path::PathBuf,
                go_seen: std::sync::Mutex<Option<bool>>,
            }
            impl AnalysisEventSink for AtEnd {
                fn emit(&self, event: AnalysisEvent) {
                    if matches!(event, AnalysisEvent::MateFinished(_)) {
                        *self.go_seen.lock().expect("記録") =
                            Some(seen(&self.dir).contains("go infinite"));
                    }
                }
            }
            let (coordinator, _recorded, dir) =
                started("coordinator-mate-order", ":", ":", 5).await;
            let at_end = Arc::new(AtEnd {
                dir: dir.clone(),
                go_seen: std::sync::Mutex::new(None),
            });
            coordinator.set_events(Arc::clone(&at_end) as _).await;
            let (mate, mate_dir) = mate_engine("coordinator-mate-order-engine").await;
            coordinator
                .start_mate_search(&mate, &StartInput::default(), HIRATE.into(), None)
                .await
                .expect("始まる");

            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");

            assert_eq!(*at_end.go_seen.lock().expect("記録"), Some(false));
            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        #[tokio::test]
        async fn a_stop_is_not_lost_while_the_mate_search_waits_for_its_turn() {
            let body = script_with(":", ":", "sleep 1; echo 'bestmove 7g7f'", "exit 0");
            let (coordinator, recorded, dir) =
                started_as("coordinator-mate-queued", &body, 5).await;
            let coordinator = Arc::new(coordinator);
            let (mate, mate_dir) = mate_engine("coordinator-mate-queued-engine").await;
            coordinator
                .start_analysis(HIRATE.to_string())
                .await
                .expect("始まる");
            let stopping = tokio::spawn({
                let coordinator = Arc::clone(&coordinator);
                async move { coordinator.stop_analysis(None, None).await }
            });
            wait_until("検討の stop が届く", || seen(&dir).contains("stop")).await;
            let starting = tokio::spawn({
                let (coordinator, mate) = (Arc::clone(&coordinator), mate.clone());
                async move {
                    coordinator
                        .start_mate_search(&mate, &StartInput::default(), HIRATE.into(), None)
                        .await
                }
            });
            tokio::time::sleep(QUIET).await;

            coordinator.stop_mate_search().await;

            stopping.await.expect("task").expect("止まる");
            match starting.await.expect("task") {
                Err(MateStartFailure::Superseded) => {}
                Ok(_) => {
                    wait_until("中止で終わる", || {
                        mate_finished(&recorded) == [MateConclusion::Cancelled]
                    })
                    .await
                }
                other => panic!("{other:?}"),
            }
            coordinator.shutdown_engine(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }
    }
}
