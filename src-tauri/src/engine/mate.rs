//! 詰み探索（`go mate`）。結論の判定、エンジンごとの応答の違い、開始の処理が重なった場合の順序、使用していない
//! 詰将棋エンジンの終了を隠蔽する。
//!
//! 検討との排他は、`search_turn` が決定する。

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use oxshogi_usi::{
    Checkmate, GoParams, InfoField, MateAnswer, MateLimit, Score, ScoreValue, StopReply,
};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use super::engines::{EngineSpec, Engines, ReadyEngine};
use super::events::{AnalysisEvent, AnalysisEvents};
use super::logging::shown;
use super::process::Ending;
use super::search::{
    self, Finished, Progress, RunningSearch, SearchEnd, SearchHandle, StopRule, StoppedBy,
};
use super::start_failure;
use super::wire::{
    AnalysisResult, MateConclusion, MateSearchFinished, MateSearchUpdate, MateStartFailure,
};

const LOGT: &str = "obs_shogi::engine::mate";

const STOP_GRACE: Duration = Duration::from_secs(3);

/// `go mate` に指定した上限の時間を過ぎた後に、エンジンが自分で終了することを待つ時間
const LIMIT_GRACE: Duration = Duration::from_secs(5);

/// 最後の探索の後に、詰将棋エンジンを保持する時間
const IDLE_LIMIT: Duration = Duration::from_secs(60);

const MAX_LOGGED: usize = 256;

/// 詰み探索と詰将棋エンジン。探索は同時に1つまでである。複製した値は、エンジンと探索を共有する
#[derive(Debug, Clone)]
pub struct MateSearch {
    engines: Engines,
    events: AnalysisEvents,
    state: Arc<Mutex<State>>,
    /// 開始の処理を1つずつ実行する
    start_order: Arc<tokio::sync::Mutex<()>>,
    idle_limit: Duration,
}

#[derive(Debug, Default)]
struct State {
    /// 開始と停止のたびに大きくする番号
    epoch: u64,
    starting: Option<CancellationToken>,
    running: Option<Running>,
    /// 最後の探索で使用したエンジン。待機させないので、他の機能は使用しない
    kept: Option<ReadyEngine>,
    finished_searches: u64,
}

#[derive(Debug, Clone)]
struct Running {
    handle: SearchHandle,
    /// 結論のイベントを発行した後に真になる
    ended: watch::Receiver<bool>,
}

/// 詰み探索の開始のリクエスト。`MateSearch::reserve` が返す
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reservation(u64);

impl State {
    fn supersede(&mut self) -> u64 {
        if let Some(starting) = self.starting.take() {
            starting.cancel();
        }
        self.epoch += 1;
        self.epoch
    }
}

async fn end(running: Option<Running>) {
    if let Some(mut running) = running {
        running.handle.stop();
        let _ = running.ended.wait_for(|ended| *ended).await;
    }
}

impl MateSearch {
    pub fn new(engines: Engines, events: AnalysisEvents) -> Self {
        Self::with_idle_limit(engines, events, IDLE_LIMIT)
    }

    fn with_idle_limit(engines: Engines, events: AnalysisEvents, idle_limit: Duration) -> Self {
        Self {
            engines,
            events,
            state: Arc::default(),
            start_order: Arc::default(),
            idle_limit,
        }
    }

    /// 開始のリクエストを登録して、実行中の開始の処理を取り消す。戻り値は `start` に渡す。
    pub fn reserve(&self) -> Reservation {
        Reservation(self.state().supersede())
    }

    /// 詰み探索を開始して、探索の識別子を返す。`position` は SFEN で、`moves` と指し手を続けてよい。`limit` の `None`
    /// は、上限がないことを示す。
    ///
    /// 実行中の詰み探索は停止する。途中経過と結論は、`AnalysisEvents` で発行する。
    ///
    /// # エラー
    ///
    /// `reserve` の後に、`stop` または次の `reserve` が呼び出された場合は `MateStartFailure::Superseded`、エンジンを
    /// 起動できない場合は `MateStartFailure::EngineFailed`、探索を開始できない場合は `MateStartFailure::Refused` を返す。
    pub async fn start(
        &self,
        reservation: Reservation,
        spec: &EngineSpec,
        position: &str,
        limit: Option<Duration>,
    ) -> Result<String, MateStartFailure> {
        self.end_running_for(reservation).await?;
        let _order = self.start_order.lock().await;
        self.end_running_for(reservation).await?;
        let cancel = CancellationToken::new();
        let kept = {
            let mut state = self.state();
            if state.epoch != reservation.0 {
                return Err(MateStartFailure::Superseded);
            }
            state.starting = Some(cancel.clone());
            state.kept.take()
        };
        let started = self.start_with(spec, kept, position, limit, &cancel).await;
        let mut state = self.state();
        if !cancel.is_cancelled() {
            state.starting = None;
        }
        started
    }

    /// 実行中の探索と、開始の処理を停止して、結論のイベントを発行するまで待つ。どちらもない場合は、何もしない。
    pub async fn stop(&self) {
        let running = {
            let mut state = self.state();
            state.supersede();
            state.running.clone()
        };
        end(running).await;
    }

    async fn end_running_for(&self, reservation: Reservation) -> Result<(), MateStartFailure> {
        let running = {
            let state = self.state();
            if state.epoch != reservation.0 {
                return Err(MateStartFailure::Superseded);
            }
            state.running.clone()
        };
        end(running).await;
        Ok(())
    }

    async fn start_with(
        &self,
        spec: &EngineSpec,
        kept: Option<ReadyEngine>,
        position: &str,
        limit: Option<Duration>,
        cancel: &CancellationToken,
    ) -> Result<String, MateStartFailure> {
        let engine = match self.engines.ready(spec, kept, None, cancel).await {
            Ok(engine) => engine,
            Err(_) if cancel.is_cancelled() => return Err(MateStartFailure::Superseded),
            Err(e) => {
                let failure =
                    start_failure::describe(&e, &spec.path, spec.eval_path.as_deref()).await;
                log::error!(target: LOGT, "start: engine failed: {:?}", failure.kind);
                return Err(MateStartFailure::EngineFailed { failure });
            }
        };
        if !engine.warnings().is_empty() {
            log::info!(target: LOGT, "start: {} warning(s)", engine.warnings().len());
        }
        let go = GoParams {
            mate: Some(limit.map_or(MateLimit::Infinite, MateLimit::Time)),
            ..GoParams::default()
        };
        let (handle, requests) = SearchHandle::new();
        let (ended, seen_end) = watch::channel(false);
        // 送る前に登録する。送っている間の停止も、この探索の終了を待つためである。
        let is_registered = {
            let mut state = self.state();
            let is_wanted = !cancel.is_cancelled();
            if is_wanted {
                state.running = Some(Running {
                    handle,
                    ended: seen_end,
                });
            }
            is_wanted
        };
        if !is_registered {
            self.engines.put_idle(engine).await;
            return Err(MateStartFailure::Superseded);
        }
        let search = match search::start(engine, position, go, requests).await {
            Ok(search) => search,
            Err(refused) => {
                let message = shown(&refused.error.to_string(), MAX_LOGGED);
                log::error!(target: LOGT, "start: search refused: {message}");
                refused.engine.end(Ending::Kill).await;
                self.state().running = None;
                ended.send_replace(true);
                return Err(MateStartFailure::Refused { message });
            }
        };
        let session_id = format!("mate_{}", uuid::Uuid::new_v4());
        log::info!(target: LOGT, "start: {session_id} limit={limit:?}");
        let task = Task {
            mate: self.clone(),
            session_id: session_id.clone(),
            ended,
        };
        tokio::spawn(task.run(search, limit));
        Ok(session_id)
    }

    /// `finished_searches` の後に探索も開始もしていない場合に、保持しているエンジンを終了させる。
    async fn end_unused(&self, finished_searches: u64) {
        tokio::time::sleep(self.idle_limit).await;
        let unused = {
            let mut state = self.state();
            let is_unused = state.finished_searches == finished_searches
                && state.running.is_none()
                && state.starting.is_none();
            is_unused.then(|| state.kept.take()).flatten()
        };
        if let Some(engine) = unused {
            log::info!(target: LOGT, "ending the engine unused for {:?}", self.idle_limit);
            self.events.emit(AnalysisEvent::MateEngineEnded);
            engine.end(Ending::Quit).await;
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// 1回の詰み探索を、結論の発行まで実行するタスク
struct Task {
    mate: MateSearch,
    session_id: String,
    ended: watch::Sender<bool>,
}

impl Task {
    async fn run(self, search: RunningSearch, limit: Option<Duration>) {
        let rule = StopRule {
            grace: STOP_GRACE,
            limit: limit.map(|limit| limit + LIMIT_GRACE),
        };
        let mut win = None;
        let finishing = search.finish(rule, |progress| match progress {
            Progress::Info(fields) => note_win(fields, &mut win),
            Progress::Result(result) => self.emit_update(result),
        });
        let Finished {
            engine,
            end,
            result,
            ..
        } = finishing.await;
        let conclusion = conclusion(end, win);
        log::info!(target: LOGT, "finish: {} {conclusion:?}", self.session_id);
        let is_lost = matches!(
            conclusion,
            MateConclusion::EngineExited | MateConclusion::StopUnanswered
        );
        let kept = if is_lost {
            engine.end(Ending::Kill).await;
            None
        } else {
            Some(engine)
        };
        self.mate
            .events
            .emit(AnalysisEvent::MateFinished(MateSearchFinished {
                session_id: self.session_id.clone(),
                conclusion,
                result,
            }));
        let finished_searches = {
            let mut state = self.mate.state();
            state.running = None;
            state.kept = kept;
            state.finished_searches += 1;
            state.finished_searches
        };
        self.ended.send_replace(true);
        self.mate.end_unused(finished_searches).await;
    }

    fn emit_update(&self, result: &AnalysisResult) {
        self.mate
            .events
            .emit(AnalysisEvent::MateUpdate(MateSearchUpdate {
                session_id: self.session_id.clone(),
                result: result.clone(),
            }));
    }
}

/// 1位の候補手の、詰みまでの手数と読み筋
#[derive(Debug, Clone, PartialEq, Eq)]
struct Win {
    plies: u32,
    moves: Vec<String>,
}

/// 1位の候補手の `score` の行で、`win` を設定し直す。`score` がない行では、変更しない。
fn note_win(fields: &[InfoField], win: &mut Option<Win>) {
    let score = fields.iter().find_map(|field| match field {
        InfoField::Score(score) => Some(score),
        _ => None,
    });
    let (Some(score), 1) = (score, search::rank(fields)) else {
        return;
    };
    let plies = match score {
        Score {
            value: ScoreValue::Mate(plies),
            bound: None,
        } => u32::try_from(*plies).ok().filter(|plies| *plies > 0),
        _ => None,
    };
    let moves = fields.iter().find_map(|field| match field {
        InfoField::Pv(moves) => Some(moves.clone()),
        _ => None,
    });
    *win = plies.map(|plies| Win {
        plies,
        moves: moves.unwrap_or_default(),
    });
}

fn conclusion(end: SearchEnd, win: Option<Win>) -> MateConclusion {
    // `checkmate` を返さないエンジンは、詰みを `score mate` だけで示す。
    let without_checkmate = match win {
        Some(Win { plies, moves }) => MateConclusion::WinFound { plies, moves },
        None => MateConclusion::NotSupported,
    };
    match end {
        SearchEnd::BestMove(_) => without_checkmate,
        SearchEnd::Checkmate(answer) => answered(answer),
        SearchEnd::Stopped {
            by: StoppedBy::Request,
            ..
        } => MateConclusion::Cancelled,
        SearchEnd::Stopped {
            by: StoppedBy::Limit,
            reply,
        } => match reply {
            StopReply::BestMove => without_checkmate,
            StopReply::Checkmate(answer) => answered(answer),
            StopReply::AlreadyAnswered => MateConclusion::Timeout,
        },
        SearchEnd::Unanswered(_) => MateConclusion::StopUnanswered,
        SearchEnd::StopFailed(_) | SearchEnd::EngineEnded => MateConclusion::EngineExited,
    }
}

fn answered(answer: MateAnswer) -> MateConclusion {
    match answer {
        MateAnswer::Answer(Checkmate::Mate(moves)) => MateConclusion::Mate { moves },
        MateAnswer::Answer(Checkmate::NoMate) => MateConclusion::NoMate,
        MateAnswer::Answer(Checkmate::Timeout) => MateConclusion::Timeout,
        MateAnswer::Answer(Checkmate::NotImplemented) => MateConclusion::NotSupported,
        MateAnswer::Unreadable(line) => {
            let line = shown(&line, MAX_LOGGED);
            log::warn!(target: LOGT, "unreadable checkmate line: {line}");
            MateConclusion::Unreadable
        }
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::engines::script::{until, ScriptEngine, DECLARES};
    use crate::engine::engines::Purpose;
    use crate::engine::events::record::Record;
    use crate::engine::wire::StartFailureKind;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const SHORT: Duration = Duration::from_millis(200);

    struct Bench {
        script: ScriptEngine,
        mate: MateSearch,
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
            Self::with_idle_limit(tag, cases, IDLE_LIMIT).await
        }

        async fn with_idle_limit(tag: &str, cases: &str, limit: Duration) -> Self {
            let script = ScriptEngine::new(tag, cases).await;
            let events = AnalysisEvents::default();
            let record = Record::default();
            events.send_to(record.clone());
            Self {
                mate: MateSearch::with_idle_limit(script.engines.clone(), events, limit),
                script,
                record,
            }
        }

        fn plain(&self) -> EngineSpec {
            self.spec(Purpose::Mate, &[])
        }

        async fn start(&self, limit: Option<Duration>) -> Result<String, MateStartFailure> {
            self.start_spec(&self.plain(), limit).await
        }

        async fn start_spec(
            &self,
            spec: &EngineSpec,
            limit: Option<Duration>,
        ) -> Result<String, MateStartFailure> {
            let reservation = self.mate.reserve();
            self.mate.start(reservation, spec, HIRATE, limit).await
        }

        /// 探索を開始して、結論を待つ。
        async fn conclude(&self, limit: Option<Duration>) -> MateConclusion {
            let before = self.record.finished().len();
            let session_id = self.start(limit).await.expect("開始できない");
            until("結論", || self.record.finished().len() > before).await;
            let finished = self.record.finished().pop().expect("結論");
            assert_eq!(finished.session_id, session_id);
            finished.conclusion
        }
    }

    fn moves(moves: &[&str]) -> Vec<String> {
        moves.iter().map(|m| (*m).to_string()).collect()
    }

    #[tokio::test]
    async fn each_answer_has_its_own_conclusion() {
        let win = |plies, moves| MateConclusion::WinFound { plies, moves };
        let cases = [
            (
                "echo 'info depth 1 pv 7g7f'; echo 'checkmate G*5b 5a4a'",
                MateConclusion::Mate {
                    moves: moves(&["G*5b", "5a4a"]),
                },
            ),
            ("echo 'checkmate nomate'", MateConclusion::NoMate),
            ("echo 'checkmate timeout'", MateConclusion::Timeout),
            ("echo 'checkmate notimplemented'", MateConclusion::NotSupported),
            ("echo 'checkmate none'", MateConclusion::Unreadable),
            ("echo checkmate", MateConclusion::Unreadable),
            ("echo 'bestmove 7g7f'", MateConclusion::NotSupported),
            (
                "echo 'info score mate 3 pv G*5b'; echo 'info nps 100'; echo 'bestmove G*5b'",
                win(3, moves(&["G*5b"])),
            ),
            (
                "echo 'info multipv 1 score mate 3'; echo 'info multipv 2 score cp 1'; echo 'bestmove G*5b'",
                win(3, Vec::new()),
            ),
            (
                "echo 'info score mate 3 pv G*5b'; echo 'info score cp 100'; echo 'bestmove G*5b'",
                MateConclusion::NotSupported,
            ),
            (
                "echo 'info multipv 2 score mate 3 pv G*5b'; echo 'bestmove 7g7f'",
                MateConclusion::NotSupported,
            ),
            (
                "echo 'info score mate 3 lowerbound pv G*5b'; echo 'bestmove 7g7f'",
                MateConclusion::NotSupported,
            ),
            (
                "echo 'info score mate -3 pv G*5b'; echo 'bestmove 7g7f'",
                MateConclusion::NotSupported,
            ),
            (
                "echo 'info score mate 0 pv G*5b'; echo 'bestmove 7g7f'",
                MateConclusion::NotSupported,
            ),
            ("exit 0", MateConclusion::EngineExited),
        ];
        for (at, (on_go, expected)) in cases.into_iter().enumerate() {
            let bench = Bench::new(&format!("mate-answer-{at}"), &format!("go*) {on_go};;")).await;
            assert_eq!(bench.conclude(None).await, expected, "{on_go}");
        }
    }

    #[tokio::test]
    async fn the_updates_and_the_result_have_the_last_candidates() {
        let many = "go*) i=1; while [ $i -le 200 ]; do echo \"info depth $i pv 7g7f\"; i=$((i+1)); done; sleep 0.3; echo 'checkmate nomate';;";
        let bench = Bench::new("mate-updates", many).await;
        bench.conclude(None).await;
        let updates = bench.record.mate_updates();
        assert!((2..20).contains(&updates.len()), "{}", updates.len());
        let last = updates.last().expect("途中経過");
        assert_eq!(last.result.candidates[0].depth, Some(200));
        let finished = bench.record.finished().pop().expect("結論");
        assert_eq!(finished.session_id, last.session_id);
        assert_eq!(finished.result.candidates[0].depth, Some(200));
    }

    #[tokio::test]
    async fn the_limit_goes_to_the_engine_and_is_enforced_after_the_grace() {
        let bench = Bench::new("mate-limit", "go*) echo 'checkmate nomate';;").await;
        bench.conclude(Some(Duration::from_secs(30))).await;
        bench.conclude(None).await;
        let go = |line: &String| line.starts_with("go").then(|| line.clone());
        let sent: Vec<String> = bench.sent().iter().filter_map(go).collect();
        assert_eq!(sent, ["go mate 30000", "go mate infinite"]);

        let ignoring = "go*) echo 'info multipv 1 score mate 1 pv G*5b';;";
        let bench = Bench::new("mate-limit-ignored", ignoring).await;
        let started = std::time::Instant::now();
        let conclusion = bench.conclude(Some(Duration::from_millis(50))).await;
        assert!(started.elapsed() >= LIMIT_GRACE);
        let win = MateConclusion::WinFound {
            plies: 1,
            moves: moves(&["G*5b"]),
        };
        assert_eq!(conclusion, win);
        assert_eq!(bench.count("stop"), 1);
    }

    #[test]
    fn the_answer_to_the_stop_at_the_limit_decides_the_conclusion() {
        let at_limit = |reply| {
            let by = StoppedBy::Limit;
            conclusion(SearchEnd::Stopped { by, reply }, None)
        };
        let checkmate = |answer| StopReply::Checkmate(MateAnswer::Answer(answer));
        assert_eq!(
            at_limit(checkmate(Checkmate::Timeout)),
            MateConclusion::Timeout
        );
        assert_eq!(
            at_limit(checkmate(Checkmate::NoMate)),
            MateConclusion::NoMate
        );
        assert_eq!(at_limit(StopReply::BestMove), MateConclusion::NotSupported);
        assert_eq!(
            at_limit(StopReply::AlreadyAnswered),
            MateConclusion::Timeout
        );
        let by_user = SearchEnd::Stopped {
            by: StoppedBy::Request,
            reply: checkmate(Checkmate::Mate(moves(&["G*5b"]))),
        };
        assert_eq!(conclusion(by_user, None), MateConclusion::Cancelled);
    }

    #[tokio::test]
    async fn a_stop_returns_after_the_conclusion_and_keeps_the_engine() {
        let slow = "stop) sleep 0.2; echo 'checkmate timeout';;";
        let bench = Bench::new("mate-stop", slow).await;
        bench.mate.stop().await;
        assert!(bench.record.finished().is_empty());

        bench.start(None).await.expect("開始できない");
        tokio::join!(bench.mate.stop(), async {
            tokio::time::sleep(SHORT / 4).await;
            bench.mate.stop().await;
            assert_eq!(bench.record.finished().len(), 1);
        });
        assert_eq!(bench.record.finished().len(), 1);
        let finished = bench.record.finished().pop().expect("結論");
        assert_eq!(finished.conclusion, MateConclusion::Cancelled);
        assert_eq!(bench.count("stop"), 1);

        let first = bench.start(None).await.expect("2回目");
        let second = bench.start(None).await.expect("実行中の開始");
        assert_ne!(first, second);
        let finished = bench.record.finished();
        assert_eq!(finished.last().expect("結論").session_id, first);
        assert_eq!(finished.len(), 2);
        assert_eq!(bench.starts(), 1);
        bench.mate.stop().await;
    }

    #[tokio::test]
    async fn an_engine_that_is_lost_is_replaced_by_the_next_start() {
        let silent = Bench::new("mate-silent", "stop) ;;").await;
        silent.start(None).await.expect("開始できない");
        silent.mate.stop().await;
        let finished = silent.record.finished().pop().expect("結論");
        assert_eq!(finished.conclusion, MateConclusion::StopUnanswered);
        assert_eq!((silent.processes.count(), silent.count("quit")), (0, 0));
        silent.start(None).await.expect("次の開始");
        assert_eq!(silent.starts(), 2);

        let dies = "go*) echo 'checkmate nomate'; exit 0;;";
        let dies = Bench::new("mate-dies-after", dies).await;
        assert_eq!(dies.conclude(None).await, MateConclusion::NoMate);
        until("終了", || dies.processes.count() == 0).await;
        assert_eq!(dies.conclude(None).await, MateConclusion::NoMate);
        assert_eq!(dies.starts(), 2);
    }

    #[tokio::test]
    async fn the_engine_is_kept_until_the_limit_after_the_last_search() {
        let answers = "go*) echo 'checkmate nomate';;";
        let limit = Duration::from_millis(500);
        let bench = Bench::with_idle_limit("mate-idle", answers, limit).await;
        bench.conclude(None).await;
        tokio::time::sleep(limit * 7 / 10).await;
        bench.conclude(None).await;
        tokio::time::sleep(limit * 7 / 10).await;
        assert_eq!(bench.processes.count(), 1, "最後の探索から数えていない");
        assert_eq!(bench.record.mate_engine_ends(), 0);
        until("終了のイベント", || {
            bench.record.mate_engine_ends() == 1
        })
        .await;
        until("終了", || bench.processes.count() == 0).await;
        assert_eq!((bench.starts(), bench.count("quit")), (1, 1));
        bench.conclude(None).await;
        assert_eq!(bench.starts(), 2);
        assert_eq!(IDLE_LIMIT, Duration::from_secs(60));
    }

    #[tokio::test]
    async fn the_kept_engine_is_set_again_or_waits_for_other_settings() {
        let cases = format!("go*) echo 'checkmate nomate';;\n{DECLARES}");
        let bench = Bench::new("mate-settings", &cases).await;
        let one = bench.spec(Purpose::Mate, &[("Threads", "1")]);
        let three = bench.spec(Purpose::Mate, &[("Threads", "3")]);
        bench.start_spec(&one, None).await.expect("開始できない");
        bench.start_spec(&three, None).await.expect("別の値");
        assert_eq!(bench.count("setoption name Threads value 3"), 1);
        assert_eq!((bench.starts(), bench.count("isready")), (1, 2));

        let mut elsewhere = three.clone();
        elsewhere.work_dir = Some("/".to_string());
        bench.start_spec(&elsewhere, None).await.expect("別の設定");
        assert_eq!((bench.starts(), bench.processes.count()), (2, 2));
        bench.start_spec(&three, None).await.expect("元の設定");
        assert_eq!((bench.starts(), bench.processes.count()), (2, 2));
    }

    #[tokio::test]
    async fn a_start_that_is_overtaken_does_not_search() {
        let loading = Bench::new("mate-loading", "isready) ;;").await;
        let (started, ()) = tokio::join!(loading.start(None), async {
            until("isready", || loading.count("isready") == 1).await;
            loading.mate.stop().await;
        });
        assert!(matches!(started, Err(MateStartFailure::Superseded)));
        assert_eq!(loading.processes.count(), 0);
        assert!(loading.record.finished().is_empty());

        let bench = Bench::new("mate-overtaken", "").await;
        let first = bench.mate.reserve();
        let second = bench.start(None).await.expect("後のリクエスト");
        let overtaken = bench.mate.start(first, &bench.plain(), HIRATE, None).await;
        assert!(matches!(overtaken, Err(MateStartFailure::Superseded)));
        assert!(bench.record.finished().is_empty(), "{second} を停止した");
        bench.mate.stop().await;
    }

    #[tokio::test]
    async fn a_start_that_cannot_search_says_why() {
        let bench = Bench::new("mate-refused", "").await;
        let reservation = bench.mate.reserve();
        let spec = bench.plain();
        let refused = bench.mate.start(reservation, &spec, "startpos", None).await;
        let Err(MateStartFailure::Refused { message }) = refused else {
            panic!("拒否しない");
        };
        assert!(message.contains("refusing a position"), "{message}");
        assert_eq!((bench.processes.count(), bench.count("quit")), (0, 0));

        let missing = EngineSpec {
            path: "/nonexistent/engine".to_string(),
            ..bench.plain()
        };
        let Err(MateStartFailure::EngineFailed { failure }) =
            bench.start_spec(&missing, None).await
        else {
            panic!("起動した");
        };
        assert_eq!(failure.kind, StartFailureKind::SpawnFailed);
        bench.start(None).await.expect("失敗の後の開始");
    }
}
