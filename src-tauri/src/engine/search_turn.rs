//! 検討と詰み探索の排他。2つの探索を同時に実行しないために、一方を停止してから、他方を開始する順序を隠蔽する。

use std::time::Duration;

use tokio::sync::{Mutex, MutexGuard};

use super::analysis::{self, Analysis, NotSearched, Request, SessionMatch};
use super::engines::{EngineSpec, Engines};
use super::events::AnalysisEvents;
use super::logging::{shown, MAX_SUMMARY_LEN};
use super::mate::MateSearch;
use super::wire::{MateStartFailure, StartFailure, StartOutcome, StartRefusal, StopOutcome};

const LOGT: &str = "obs_shogi::engine::search_turn";

/// 検討と詰み探索の操作。アプリに1つだけ作成する
#[derive(Debug)]
pub struct SearchTurn {
    analysis: Analysis,
    mate: MateSearch,
    /// 停止と、その後の開始を、1つの操作ごとに実行する
    turn: Mutex<()>,
}

impl SearchTurn {
    pub fn new(engines: Engines, events: AnalysisEvents) -> Self {
        Self {
            analysis: Analysis::new(engines.clone(), events.clone()),
            mate: MateSearch::new(engines, events),
            turn: Mutex::new(()),
        }
    }

    /// 実行中の検討を停止して、検討のエンジンを起動する。詰み探索は停止しない。
    ///
    /// 同じ設定のエンジンがある場合は、起動しないで、前の起動の結果を返す。`readyok` を待つ時間に上限はない。
    ///
    /// # エラー
    ///
    /// `Analysis::finish_start` のエラーを返す。失敗した場合も、前の検討は停止する。`request` が処理済みの番号より
    /// 小さい場合は、何も実行しないで `StartFailureKind::Cancelled` を返す。
    pub async fn start_analysis_engine(
        &self,
        spec: EngineSpec,
        request: Request,
    ) -> Result<StartOutcome, StartFailure> {
        if self.analysis.is_superseded(request) {
            return Err(analysis::superseded().await);
        }
        let start = {
            let _turn = self.turn.lock().await;
            self.stop_analysis_in_turn("start_analysis_engine").await;
            self.analysis.begin_start(spec, request).await
        };
        let Some(start) = start else {
            return Err(analysis::superseded().await);
        };
        let outcome = self.analysis.finish_start(start).await?;
        log::info!(
            target: LOGT,
            "start_analysis_engine: ok ({} warning(s))",
            outcome.warnings.len()
        );
        Ok(outcome)
    }

    /// 検討を停止して、検討のエンジンの使用を終了する。`request` が処理済みの番号より小さい場合は、何もしない。
    pub async fn shutdown_engine(&self, request: Request) {
        if self.analysis.is_superseded(request) {
            log::info!(target: LOGT, "shutdown_engine: superseded");
            return;
        }
        let _turn = self.turn.lock().await;
        self.stop_analysis_in_turn("shutdown").await;
        self.analysis.end(request).await;
        log::info!(target: LOGT, "shutdown_engine: ok");
    }

    /// 実行中の検討と詰み探索を停止して、`position` の検討を開始する。エンジンの起動の処理中の場合は、完了を待つ。
    /// 戻り値は、セッションの識別子である。
    ///
    /// # エラー
    ///
    /// `Analysis::search` のエラーを返す。
    pub async fn start_analysis(&self, position: &str) -> Result<String, StartRefusal> {
        loop {
            let _turn = self.turn_after_start().await;
            if !self.analysis.has_engine() {
                return Err(analysis::no_engine());
            }
            if self.stop_analysis_in_turn("start_analysis").await == StopOutcome::Unanswered {
                return Err(analysis::not_answered());
            }
            analysis::check_position(position)?;
            self.mate.stop().await;
            match self.analysis.search(position).await {
                Ok(session_id) => {
                    log::info!(target: LOGT, "start_analysis: ok session_id={session_id}");
                    return Ok(session_id);
                }
                Err(NotSearched::Replacing) => {}
                Err(NotSearched::Refused(refusal)) => return Err(refusal),
            }
        }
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
        session_id: Option<&str>,
        by: Option<&str>,
    ) -> Result<StopOutcome, String> {
        let by = by.unwrap_or("unnamed");
        let _turn = self.turn.lock().await;
        if let Some(session_id) = session_id {
            log::info!(target: LOGT, "{}", stop_line(session_id, by));
            if self.analysis.session_match(session_id) == SessionMatch::Another {
                let session_id = shown(session_id, MAX_SUMMARY_LEN);
                log::warn!(target: LOGT, "stop_analysis: '{session_id}' is not running");
                return Err(format!("unknown analysis session: {session_id}"));
            }
        }
        Ok(self.stop_analysis_in_turn(by).await)
    }

    /// 検討の探索を停止して、詰み探索を開始する。検討のエンジンは終了させない。`limit` の `None` は、上限がないことを
    /// 示す。戻り値は、探索の識別子である。
    ///
    /// # エラー
    ///
    /// 検討のエンジンが `stop` に `bestmove` を返さない場合は `MateStartFailure::AnalysisUnresponsive` を返して、詰将棋
    /// エンジンを起動しない。その他は `MateSearch::start` のエラーを返す。
    pub async fn start_mate_search(
        &self,
        spec: &EngineSpec,
        position: &str,
        limit: Option<Duration>,
    ) -> Result<String, MateStartFailure> {
        let reservation = {
            let _turn = self.turn.lock().await;
            // 検討の停止を待っている間の `stop_mate_search` も、この開始を取り消す。
            let reservation = self.mate.reserve();
            if self.stop_analysis_in_turn("mate-search").await == StopOutcome::Unanswered {
                return Err(MateStartFailure::AnalysisUnresponsive);
            }
            reservation
        };
        self.mate.start(reservation, spec, position, limit).await
    }

    /// 詰み探索を停止して、結論のイベントを発行するまで待つ。開始の処理中の場合は、取り消す。
    pub async fn stop_mate_search(&self) {
        let _turn = self.turn.lock().await;
        self.mate.stop().await;
    }

    async fn turn_after_start(&self) -> MutexGuard<'_, ()> {
        loop {
            self.analysis.wait_started().await;
            let turn = self.turn.lock().await;
            if !self.analysis.is_starting() {
                return turn;
            }
        }
    }

    async fn stop_analysis_in_turn(&self, by: &str) -> StopOutcome {
        let outcome = self.analysis.stop().await;
        let by = shown(by, MAX_SUMMARY_LEN);
        log::info!(target: LOGT, "stop: {outcome:?} by='{by}'");
        outcome
    }
}

fn stop_line(session_id: &str, by: &str) -> String {
    format!(
        "stop_analysis: session_id='{}' by='{}'",
        shown(session_id, MAX_SUMMARY_LEN),
        shown(by, MAX_SUMMARY_LEN)
    )
}

#[cfg(test)]
mod log_lines {
    use super::*;
    use crate::engine::logging::MAX_LINE_BYTES;

    #[test]
    fn the_session_and_the_caller_make_one_bounded_line() {
        let long = format!("a\nb{}", "\u{10ffff}".repeat(50_000));
        let line = stop_line(&long, &long);
        assert!(line.len() <= MAX_LINE_BYTES, "{}", line.len());
        assert!(!line.contains('\n'));
        let id = format!("infinite_{}", uuid::Uuid::new_v4());
        assert!(stop_line(&id, "user").contains(&id));
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use std::time::Instant;

    use super::*;
    use crate::engine::engines::script::{until, ScriptEngine, DECLARES, LONG};
    use crate::engine::engines::{Purpose, ReadyEngine};
    use crate::engine::events::record::Record;
    use crate::engine::process::Ending;
    use crate::engine::wire::{
        MateConclusion, StartFailureKind, StartRefusalReason, UnresponsiveReason,
    };

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const QUIET: Duration = Duration::from_millis(300);
    const SILENT: &str = "stop) ;;";
    /// 2回目からの起動だけ、`readyok` までに時間がかかるエンジン
    const SLOW_SECOND_START: &str =
        "isready) if [ -e started ]; then sleep 0.5; fi; touch started; echo readyok;;";

    struct Bench {
        script: ScriptEngine,
        turn: SearchTurn,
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
            let events = AnalysisEvents::default();
            let record = Record::default();
            events.send_to(record.clone());
            Self {
                turn: SearchTurn::new(script.engines.clone(), events),
                script,
                record,
            }
        }

        /// `request` が1の起動まで完了した値を返す。
        async fn started(tag: &str, cases: &str) -> Self {
            let bench = Self::new(tag, cases).await;
            bench.start_engine(&[], 1).await.expect("起動できない");
            bench
        }

        async fn start_engine(
            &self,
            values: &[(&str, &str)],
            request: Request,
        ) -> Result<StartOutcome, StartFailure> {
            let spec = self.spec(Purpose::Analysis, values);
            self.turn.start_analysis_engine(spec, request).await
        }

        async fn analyze(&self) -> String {
            self.turn
                .start_analysis(HIRATE)
                .await
                .expect("検討を開始できない")
        }

        async fn stop(&self) -> StopOutcome {
            self.turn.stop_analysis(None, None).await.expect("停止")
        }

        async fn start_mate(&self) -> Result<String, MateStartFailure> {
            let spec = self.spec(Purpose::Mate, &[]);
            self.turn.start_mate_search(&spec, HIRATE, None).await
        }

        async fn take_for_game(&self) -> ReadyEngine {
            self.ready(&self.spec(Purpose::Game { ponder: false }, &[]))
                .await
        }

        async fn sent_after(&self, before: usize, count: usize) -> Vec<String> {
            until("送った行", || self.sent().len() >= before + count).await;
            self.sent()[before..].to_vec()
        }
    }

    fn position(moves: &str) -> String {
        format!("position sfen {HIRATE}{moves}")
    }

    #[tokio::test]
    async fn the_analysis_starts_and_stops_and_starts_again() {
        let bench = Bench::started("turn-basic", "").await;
        let first = bench.analyze().await;
        let second = bench
            .turn
            .start_analysis(&format!("{HIRATE} moves 7g7f"))
            .await;
        let second = second.expect("実行中の検討がある状態の開始");
        assert_ne!(first, second);
        let sent = bench.sent_after(3, 5).await;
        let expected = [
            position(""),
            "go infinite".to_string(),
            "stop".to_string(),
            position(" moves 7g7f"),
            "go infinite".to_string(),
        ];
        assert_eq!(sent, expected);
        until("途中経過", || bench.record.updates() >= 1).await;

        let unknown = bench.turn.stop_analysis(Some(&first), Some("test")).await;
        assert_eq!(unknown, Err(format!("unknown analysis session: {first}")));
        assert_eq!(bench.count("stop"), 1);
        for _ in 0..2 {
            let stopped = bench.turn.stop_analysis(Some(&second), None).await;
            assert_eq!(stopped, Ok(StopOutcome::Stopped));
        }
        assert_eq!(bench.count("stop"), 2);
        assert!(
            bench.record.completes().is_empty(),
            "`stop` への応答は完了ではない"
        );
        let updates = bench.record.updates();
        tokio::time::sleep(QUIET).await;
        assert_eq!(bench.record.updates(), updates, "停止した後の途中経過");
        assert!(updates >= 1);
        bench.analyze().await;
        assert_eq!(bench.starts(), 1);
    }

    #[tokio::test]
    async fn a_start_without_an_engine_is_refused() {
        let bench = Bench::new("turn-no-engine", "").await;
        assert_eq!(bench.stop().await, StopOutcome::Stopped);
        let refused = bench
            .turn
            .start_analysis(HIRATE)
            .await
            .expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::NoEngine);
        assert_eq!(refused.message, "the analysis engine is not running");
    }

    #[tokio::test]
    async fn a_refused_analysis_does_not_stop_the_mate_search() {
        let bench = Bench::new("turn-refused-mate", "").await;
        bench.start_mate().await.expect("詰み探索");
        until("go mate", || bench.count("go mate infinite") == 1).await;
        let refused = bench.turn.start_analysis(HIRATE).await;
        assert!(refused.is_err());
        assert_eq!(bench.count("stop"), 0);
        assert!(bench.record.finished().is_empty());
        bench.turn.stop_mate_search().await;
    }

    #[tokio::test]
    async fn an_analysis_waits_for_a_start_that_is_registered_before_it() {
        let bench = Bench::new("turn-registered", "").await;
        let turn = bench.turn.turn.lock().await;
        // `join!` は記載した順に開始するので、起動が、検討より先に `turn` を待つ。
        let (started, session, ()) = tokio::join!(
            bench.start_engine(&[], 1),
            bench.turn.start_analysis(HIRATE),
            async { drop(turn) }
        );
        started.expect("起動");
        session.expect("起動の完了を待たないで拒否した");
    }

    #[tokio::test]
    async fn an_older_request_does_not_stop_the_analysis() {
        let bench = Bench::new("turn-older-running", "").await;
        bench.start_engine(&[], 5).await.expect("起動");
        bench.analyze().await;
        bench.start_engine(&[], 4).await.expect_err("古い番号");
        bench.turn.shutdown_engine(4).await;
        assert_eq!(bench.count("stop"), 0);
        bench.start_engine(&[], 5).await.expect("同じ番号");
        assert_eq!((bench.starts(), bench.count("stop")), (1, 1));
    }

    #[tokio::test]
    async fn a_position_that_cannot_be_sent_stops_what_ran_before() {
        let bench = Bench::started("turn-position", "").await;
        bench.analyze().await;
        let refused = bench
            .turn
            .start_analysis("bad\nline")
            .await
            .expect_err("改行");
        assert_eq!(refused.reason, StartRefusalReason::Refused);
        assert_eq!(
            refused.message,
            "Position setting failed: Communication failed: \
             position string contains forbidden control character"
        );
        assert_eq!(bench.count("stop"), 1);
        let refused = bench
            .turn
            .start_analysis("startpos")
            .await
            .expect_err("SFEN ではない");
        assert_eq!(refused.reason, StartRefusalReason::Refused);
        let text = "Failed to start infinite analysis: Invalid engine state: \
                    refusing a position that USI cannot write: ";
        assert!(refused.message.starts_with(text), "{}", refused.message);
        bench.analyze().await;
        assert_eq!(bench.starts(), 1);
    }

    #[tokio::test]
    async fn an_analysis_the_engine_ends_is_complete_and_the_next_can_start() {
        let bench = Bench::started(
            "turn-complete",
            "go*) echo 'info depth 1 pv 7g7f'; echo 'bestmove 7g7f';;",
        )
        .await;
        for done in 1..=20 {
            let session_id = bench.analyze().await;
            until("完了", || bench.record.completes().len() == done).await;
            let complete = bench.record.completes().pop().expect("完了");
            assert_eq!(complete.session_id, session_id);
            assert_eq!(complete.result.candidates.len(), 1);
        }
        assert_eq!(
            bench.count("stop"),
            0,
            "完了した時点でセッションが残っている"
        );
        assert_eq!(bench.starts(), 1);
    }

    #[tokio::test]
    async fn an_engine_that_ends_is_reported_once_for_each_request_that_used_it() {
        let bench = Bench::started("turn-exit", "go*) echo 'info depth 1'; exit 1;;").await;
        bench.start_engine(&[], 7).await.expect("同じ設定");
        assert_eq!(bench.starts(), 1);
        bench.analyze().await;
        until("終了", || bench.record.exits().len() == 2).await;
        let mut requests: Vec<u64> = bench.record.exits().iter().map(|e| e.request).collect();
        requests.sort_unstable();
        assert_eq!(requests, [1, 7]);
        for exited in bench.record.exits() {
            assert!(exited
                .last_output
                .is_some_and(|o| o.contains("info depth 1")));
        }
        assert!(bench.record.completes().is_empty());

        // 終了したエンジンは「エンジンがない」ではなく「書き込めない」になる。
        let refused = bench
            .turn
            .start_analysis(HIRATE)
            .await
            .expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::Unreachable);
        bench.start_engine(&[], 8).await.expect("同じ設定の起動");
        assert_eq!(bench.starts(), 2);
    }

    #[tokio::test]
    async fn an_idle_engine_that_ends_is_reported_and_one_we_end_is_not() {
        let dies = "isready) echo readyok; (sleep 0.3; kill -9 $$) & ;;";
        let dies = Bench::started("turn-exit-idle", dies).await;
        until("終了", || !dies.record.exits().is_empty()).await;
        assert_eq!(dies.record.exits()[0].request, 1);

        let bench = Bench::started("turn-shutdown", "").await;
        bench.turn.shutdown_engine(2).await;
        assert_eq!(bench.processes.count(), 1, "待機させないで終了させた");
        bench.processes.end_all().await;
        tokio::time::sleep(QUIET).await;
        assert!(bench.record.exits().is_empty());
        let refused = bench
            .turn
            .start_analysis(HIRATE)
            .await
            .expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::NoEngine);

        let on_stop = Bench::started("turn-exit-on-stop", "stop) exit 0;;").await;
        on_stop.analyze().await;
        assert_eq!(on_stop.stop().await, StopOutcome::Stopped);
        until("終了", || on_stop.record.exits().len() == 1).await;
        assert!(on_stop.record.unresponsive().is_empty());
    }

    #[tokio::test]
    async fn an_unanswered_stop_refuses_the_next_start_until_the_answer() {
        let late = "stop) sleep 4; echo 'bestmove 7g7f';;";
        let bench = Bench::started("turn-late", late).await;
        let session_id = bench.analyze().await;
        let stopped = bench.turn.stop_analysis(Some(&session_id), None).await;
        assert_eq!(stopped, Ok(StopOutcome::Unanswered));
        let unresponsive = bench.record.unresponsive();
        assert_eq!(unresponsive.len(), 1);
        assert_eq!(unresponsive[0].request, 1);
        assert_eq!(unresponsive[0].reason, UnresponsiveReason::NoAnswer);
        let output = unresponsive[0].last_output.as_deref();
        assert!(output.is_some_and(|output| output.contains("info depth 1")));

        let again = Instant::now();
        assert_eq!(bench.stop().await, StopOutcome::Unanswered);
        let refused = bench
            .turn
            .start_analysis(HIRATE)
            .await
            .expect_err("開始した");
        assert!(again.elapsed() < QUIET, "待ち直した");
        assert_eq!(refused.reason, StartRefusalReason::Unreachable);
        assert_eq!(refused.message, "the engine has not answered stop yet");
        assert!(matches!(
            bench.start_mate().await,
            Err(MateStartFailure::AnalysisUnresponsive)
        ));
        assert_eq!((bench.count("stop"), bench.count("go infinite")), (1, 1));
        assert_eq!(bench.starts(), 1, "詰将棋エンジンを起動した");

        // `Unanswered` を返した回数と同じ回数だけ発行する。
        assert_eq!(bench.record.unresponsive().len(), 4);
        until("遅れた応答", || bench.record.answers().len() == 4).await;
        assert_eq!(bench.record.answers(), [1, 1, 1, 1]);
        assert!(bench.record.completes().is_empty());
        bench.analyze().await;
        assert_eq!(bench.starts(), 1);
    }

    #[tokio::test]
    async fn a_silent_engine_is_killed_without_quit() {
        let restarted = Bench::started("turn-silent-restart", SILENT).await;
        let ended = Bench::started("turn-silent-end", SILENT).await;
        tokio::join!(
            async {
                restarted.analyze().await;
                assert_eq!(restarted.stop().await, StopOutcome::Unanswered);
                restarted.start_engine(&[], 2).await.expect("起動し直し");
                assert_eq!((restarted.starts(), restarted.count("quit")), (2, 0));
                until("前のプロセス", || restarted.processes.count() == 1).await;
                // 停止と起動の2つの操作が、応答がないことを発行する。
                assert_eq!(restarted.record.unresponsive().len(), 2);
                until("応答", || restarted.record.answers() == [1, 1]).await;
                restarted.analyze().await;
            },
            async {
                ended.analyze().await;
                ended.turn.shutdown_engine(2).await;
                assert_eq!((ended.processes.count(), ended.count("quit")), (0, 0));
            }
        );
        assert!(ended.record.exits().is_empty());
    }

    #[tokio::test]
    async fn an_engine_that_stops_reading_is_unreachable() {
        let bench = Bench::started("turn-unwritable", "isready) echo readyok; sleep 30;;").await;
        let long = format!("{HIRATE} moves{}", " 7g7f 7c7d 7f7g 7d7c".repeat(100_000));
        let refused = bench
            .turn
            .start_analysis(&long)
            .await
            .expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::Unreachable);
        until("イベント", || bench.record.unresponsive().len() == 1).await;
        let unresponsive = bench.record.unresponsive().pop().expect("イベント");
        assert_eq!(unresponsive.reason, UnresponsiveReason::Unwritable);
        assert!(bench.record.exits().is_empty());
    }

    #[tokio::test]
    async fn the_engine_is_kept_for_the_same_settings_and_set_for_others() {
        let bench = Bench::new("turn-settings", DECLARES).await;
        let first = bench
            .start_engine(&[("Threads", "1")], 1)
            .await
            .expect("起動");
        until("usinewgame", || bench.count("usinewgame") == 1).await;
        let before = bench.sent().len();
        let again = bench
            .start_engine(&[("Threads", "1")], 2)
            .await
            .expect("同じ設定");
        assert_eq!(format!("{first:?}"), format!("{again:?}"));
        assert_eq!(bench.sent().len(), before, "同じ設定で送り直した");

        bench.analyze().await;
        bench
            .start_engine(&[("Threads", "3")], 3)
            .await
            .expect("別の値");
        assert_eq!((bench.starts(), bench.count("stop")), (1, 1));
        assert_eq!(bench.count("setoption name Threads value 3"), 1);
        bench.analyze().await;

        let mut elsewhere = bench.spec(Purpose::Analysis, &[("Threads", "3")]);
        elsewhere.work_dir = Some("/".to_string());
        bench
            .turn
            .start_analysis_engine(elsewhere, 4)
            .await
            .expect("別の設定");
        assert_eq!((bench.starts(), bench.processes.count()), (2, 2));
        bench
            .start_engine(&[("Threads", "3")], 5)
            .await
            .expect("元の設定");
        assert_eq!((bench.starts(), bench.processes.count()), (2, 2));
    }

    #[tokio::test]
    async fn an_older_request_changes_nothing() {
        let bench = Bench::new("turn-older", "go*) exit 0;;").await;
        bench.start_engine(&[], 5).await.expect("起動");
        let refused = bench
            .start_engine(&[("X", "1")], 4)
            .await
            .expect_err("古い番号");
        assert_eq!(refused.kind, StartFailureKind::Cancelled);
        bench.turn.shutdown_engine(4).await;
        assert_eq!(bench.starts(), 1);
        bench.analyze().await;
        until("終了", || !bench.record.exits().is_empty()).await;
        assert_eq!(bench.record.exits()[0].request, 5);
    }

    #[tokio::test]
    async fn a_start_in_progress_is_cancelled_by_every_newer_request() {
        let slow = "isready) while [ -e hold ]; do sleep 0.05; done; echo readyok;;";
        for newer in ["shutdown", "start", "invalid"] {
            let bench = Bench::new(&format!("turn-cancel-{newer}"), slow).await;
            let hold = bench.dir.join("hold");
            std::fs::write(&hold, "").expect("書けない");
            let (first, ()) = tokio::join!(bench.start_engine(&[], 1), async {
                until("isready", || bench.count("isready") == 1).await;
                std::fs::remove_file(&hold).expect("削除できない");
                match newer {
                    "shutdown" => bench.turn.shutdown_engine(2).await,
                    "start" => {
                        bench.start_engine(&[], 2).await.expect("新しい起動");
                    }
                    _ => {
                        let refused = bench.start_engine(&[("EvalDir", "/eval\nquit")], 2).await;
                        let kind = refused.expect_err("改行").kind;
                        assert_eq!(kind, StartFailureKind::InvalidValue);
                    }
                }
            });
            let first = first.expect_err("取り消していない");
            assert_eq!(first.kind, StartFailureKind::Cancelled, "{newer}");
            let expected = usize::from(newer == "start");
            until("残るプロセス", || bench.processes.count() == expected).await;
            assert!(bench.record.exits().is_empty(), "{newer}");
            let analysis = bench.turn.start_analysis(HIRATE).await;
            assert_eq!(analysis.is_ok(), newer == "start", "{newer}");
        }
    }

    #[tokio::test]
    async fn an_analysis_waits_for_the_engine_that_is_starting() {
        let bench = Bench::new("turn-wait", "isready) sleep 0.4; echo readyok;;").await;
        let (started, session_id) = tokio::join!(bench.start_engine(&[], 1), async {
            until("起動", || bench.starts() == 1).await;
            bench.analyze().await
        });
        started.expect("起動");
        assert!(session_id.starts_with("infinite_"));
    }

    #[tokio::test]
    async fn a_failed_start_leaves_no_engine_and_the_next_one_works() {
        let bench = Bench::started("turn-failed", "").await;
        bench.analyze().await;
        let missing = EngineSpec {
            path: "/nonexistent/engine".to_string(),
            ..bench.spec(Purpose::Analysis, &[])
        };
        let failed = bench.turn.start_analysis_engine(missing, 2).await;
        assert_eq!(
            failed.expect_err("起動した").kind,
            StartFailureKind::SpawnFailed
        );
        assert_eq!(bench.count("stop"), 1);
        let refused = bench
            .turn
            .start_analysis(HIRATE)
            .await
            .expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::NoEngine);
        bench.start_engine(&[], 3).await.expect("次の起動");
        bench.analyze().await;
        assert_eq!(bench.starts(), 1, "待機しているエンジンを使用しなかった");
    }

    #[tokio::test]
    async fn an_engine_that_a_game_uses_is_replaced() {
        let bench = Bench::started("turn-lent", SLOW_SECOND_START).await;
        let game = bench.take_for_game().await;
        // 代わりのエンジンの起動が完了するまで待つので、「エンジンがない」にならない。
        bench.analyze().await;
        assert_eq!((bench.starts(), bench.processes.count()), (2, 2));
        game.end(Ending::Kill).await;
        tokio::time::sleep(QUIET).await;
        assert!(
            bench.record.exits().is_empty(),
            "対局のエンジンの終了を発行した"
        );
        assert_eq!(bench.stop().await, StopOutcome::Stopped);
    }

    #[tokio::test]
    async fn an_engine_that_a_game_uses_while_a_start_stops_the_mate_search_is_replaced() {
        let bench = Bench::started("turn-lent-in-start", SLOW_SECOND_START).await;
        let slow_stop = "stop) sleep 0.3; echo 'bestmove 7g7f';;";
        let mate = ScriptEngine::new("turn-lent-in-start-mate", slow_stop).await;
        let mate_spec = mate.spec(Purpose::Mate, &[]);
        let searching = bench.turn.start_mate_search(&mate_spec, HIRATE, None);
        searching.await.expect("詰み探索");
        until("go mate", || mate.count("go mate infinite") == 1).await;
        let (started, _game) = tokio::join!(bench.turn.start_analysis(HIRATE), async {
            until("stop", || mate.count("stop") == 1).await;
            bench.take_for_game().await
        });
        started.expect("代わりの起動を待たないで拒否した");
        assert_eq!(bench.starts(), 2);
    }

    #[tokio::test]
    async fn a_start_that_is_dropped_does_not_leave_the_others_waiting() {
        let bench = Bench::new("turn-dropped", "isready) sleep 5; echo readyok;;").await;
        tokio::select! {
            _ = bench.start_engine(&[], 1) => panic!("起動が先に完了した"),
            () = until("isready", || bench.count("isready") == 1) => {}
        }
        let refused = tokio::time::timeout(LONG, bench.turn.start_analysis(HIRATE)).await;
        let refused = refused.expect("返らない").expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::NoEngine);
        until("プロセス", || bench.processes.count() == 0).await;
    }

    #[tokio::test]
    async fn a_dropped_start_does_not_remove_the_start_after_it() {
        let slow = "isready) sleep 0.3; echo readyok;;";
        let bench = Bench::new("turn-dropped-old", slow).await;
        let mut first = Box::pin(bench.start_engine(&[], 1));
        tokio::select! {
            _ = &mut first => panic!("起動が先に完了した"),
            () = until("isready", || bench.count("isready") == 1) => {}
        }
        // `join!` は記載した順に開始するので、次の起動の登録と検討の開始の後に、前の起動をドロップする。
        let (second, session, ()) = tokio::join!(
            bench.start_engine(&[], 2),
            bench.turn.start_analysis(HIRATE),
            async { drop(first) }
        );
        second.expect("起動");
        session.expect("次の起動の登録を削除した");
    }

    #[tokio::test]
    async fn an_analyzing_engine_is_not_used_by_a_game_until_it_stops() {
        let bench = Bench::started("turn-not-lent", "").await;
        bench.analyze().await;
        let game = bench.take_for_game().await;
        assert_eq!(bench.starts(), 2, "検討中のエンジンを使用した");
        game.end(Ending::Kill).await;
        bench.stop().await;
        let game = bench.take_for_game().await;
        assert!(!game.usi().has_ended());
        until("代わり", || bench.starts() == 3).await;
    }

    #[tokio::test]
    async fn an_engine_that_ends_in_a_game_is_not_the_end_of_the_analysis_engine() {
        let bench = Bench::started("turn-lent-ends", "gameover*) exit 1;;").await;
        let game = bench.take_for_game().await;
        until("代わり", || bench.starts() == 2).await;
        let _ = game.usi().game_over(oxshogi_usi::GameResult::Win).await;
        until("終了", || game.usi().has_ended()).await;
        tokio::time::sleep(QUIET).await;
        assert!(bench.record.exits().is_empty());
    }

    #[tokio::test]
    async fn a_replacement_that_fails_is_reported_as_the_end_of_the_engine() {
        let once = "usi) if [ -e started ]; then exit 3; fi; touch started; echo 'id name T'; echo usiok;;";
        let bench = Bench::started("turn-replace-fails", once).await;
        let _game = bench.take_for_game().await;
        until("終了", || bench.record.exits().len() == 1).await;
        let exited = bench.record.exits().pop().expect("終了");
        assert_eq!((exited.request, exited.last_output), (1, None));
        let refused = bench
            .turn
            .start_analysis(HIRATE)
            .await
            .expect_err("開始した");
        assert_eq!(refused.reason, StartRefusalReason::NoEngine);
    }

    #[tokio::test]
    async fn only_one_of_the_two_searches_runs() {
        let bench = Bench::started("turn-exclusive", "").await;
        let mate = ScriptEngine::new("turn-exclusive-mate", "").await;
        let mate_spec = mate.spec(Purpose::Mate, &[]);
        bench.analyze().await;
        let first = bench.turn.start_mate_search(&mate_spec, HIRATE, None).await;
        let first = first.expect("詰み探索");
        assert_eq!(bench.count("stop"), 1);
        assert_eq!(bench.count("quit"), 0);

        // 起動と終了は、詰み探索を停止しない。
        bench.start_engine(&[("X", "1")], 2).await.expect("起動");
        assert!(bench.record.finished().is_empty());

        bench.analyze().await;
        let finished = bench.record.finished();
        assert_eq!(finished.len(), 1);
        assert_eq!(finished[0].session_id, first);
        assert_eq!(finished[0].conclusion, MateConclusion::Cancelled);
        assert_eq!((bench.starts(), mate.starts()), (1, 1));

        bench.turn.stop_mate_search().await;
        assert_eq!(bench.record.finished().len(), 1);
    }

    #[tokio::test]
    async fn a_mate_stop_is_not_lost_while_the_analysis_is_stopping() {
        let slow = "'go infinite') echo 'info depth 1';;\nstop) sleep 0.4; echo 'bestmove 7g7f';;";
        let bench = Bench::started("turn-mate-stop", slow).await;
        bench.analyze().await;
        let (started, ()) = tokio::join!(bench.start_mate(), async {
            until("検討の停止", || bench.count("stop") == 1).await;
            bench.turn.stop_mate_search().await;
        });
        match started {
            Err(MateStartFailure::Superseded) => {}
            Ok(session_id) => {
                until("取り消し", || !bench.record.finished().is_empty()).await;
                let finished = &bench.record.finished()[0];
                assert_eq!(finished.session_id, session_id);
                assert_eq!(finished.conclusion, MateConclusion::Cancelled);
            }
            Err(other) => panic!("{other:?}"),
        }
    }

    #[tokio::test]
    async fn starts_and_stops_at_once_leave_no_search_without_a_session() {
        let bench = Bench::started("turn-at-once", "").await;
        for _ in 0..20 {
            let (started, stopped) = tokio::join!(
                bench.turn.start_analysis(HIRATE),
                bench.turn.stop_analysis(None, None)
            );
            let session_id = started.expect("開始");
            stopped.expect("停止");
            tokio::time::timeout(LONG, bench.turn.stop_analysis(Some(&session_id), None))
                .await
                .expect("停止しない")
                .expect("停止");
            let (go, stop) = (bench.count("go infinite"), bench.count("stop"));
            assert_eq!(go, stop, "停止していない探索がある");
        }
    }
}
