//! 1回の探索の、開始から終了までの処理。`info` の行の候補手への集約、件数の上限、途中経過の間隔、停止と行の
//! 受信の順序を隠蔽する。結果の意味は、使用する側が判定する。

use std::time::Duration;

use oxshogi_usi::{BestMove, Checkmate, GoParams, InfoField, Score, ScoreValue, SearchLine};
use oxshogi_usi::{MateAnswer, StopReply};
use tokio::sync::{mpsc, oneshot};
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;

use super::engines::ReadyEngine;
use super::error::EngineError;
use super::usi::{LateAnswer, SearchLines, StopAnswer};
use super::wire::{AnalysisCandidate, AnalysisResult, Evaluation, EvaluationKind};

const LOGT: &str = "obs_shogi::engine::search";

/// 途中経過を渡す間隔の下限
const UPDATE_INTERVAL: Duration = Duration::from_millis(100);

/// 保持する候補手の数の上限。やねうら王の `MultiPV` の最大値と等しい
const MAX_CANDIDATES: u32 = 600;

/// 1つの候補手の読み筋の長さの上限
const MAX_PV: usize = 2_000;

/// 実行中の探索の操作。探索を開始する前に作成できる
#[derive(Debug, Clone)]
pub struct SearchHandle {
    stop: CancellationToken,
    ponderhits: mpsc::UnboundedSender<PonderhitReply>,
}

type PonderhitReply = oneshot::Sender<Result<(), EngineError>>;

/// `SearchHandle` の操作を受信する値。1回の探索に使用する
#[derive(Debug)]
pub struct SearchRequests {
    stop: CancellationToken,
    ponderhits: mpsc::UnboundedReceiver<PonderhitReply>,
}

impl SearchHandle {
    pub fn new() -> (Self, SearchRequests) {
        let stop = CancellationToken::new();
        let (sender, ponderhits) = mpsc::unbounded_channel();
        let handle = Self {
            stop: stop.clone(),
            ponderhits: sender,
        };
        (handle, SearchRequests { stop, ponderhits })
    }

    /// 探索の停止を依頼する。停止の完了は、`RunningSearch::finish` が返ることで分かる。
    pub fn stop(&self) {
        self.stop.cancel();
    }

    /// `ponderhit` を送って、書き込みが完了するまで待つ。探索が終了している場合は、送らないで `Ok` を返す。
    ///
    /// # エラー
    ///
    /// `ponderhit` を書き込めない場合、先読みではない探索の場合、`bestmove` の受信と探索の終了の間に呼び出した場合に
    /// 返す。
    pub async fn ponderhit(&self) -> Result<(), EngineError> {
        let (reply, replied) = oneshot::channel();
        if self.ponderhits.send(reply).is_err() {
            return Ok(());
        }
        replied.await.unwrap_or(Ok(()))
    }
}

/// 開始した探索と、探索に使用しているエンジン。ドロップすると、エンジンのプロセスを強制終了する
#[derive(Debug)]
pub struct RunningSearch {
    engine: ReadyEngine,
    lines: SearchLines,
    requests: SearchRequests,
    on_checkmate: OnCheckmate,
}

/// `checkmate` の行を受信した場合の処理
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OnCheckmate {
    /// 探索を終了する（`go mate`）
    End,
    /// 結果の `mate_sequence` に記録して、途中経過として渡す（`go infinite`）
    Record,
    /// 何もしない（対局の `go`）
    Ignore,
}

impl OnCheckmate {
    fn of(go: &GoParams) -> Self {
        if go.mate.is_some() {
            Self::End
        } else if go.infinite {
            Self::Record
        } else {
            Self::Ignore
        }
    }
}

/// 探索を開始できなかった理由と、使用しなかったエンジン
#[derive(Debug)]
pub struct NotStarted {
    pub engine: ReadyEngine,
    pub error: EngineError,
}

/// 探索の途中で `RunningSearch::finish` が渡す値
#[derive(Debug)]
pub enum Progress<'a> {
    /// 受信した1行の `info` の項目
    Info(&'a [InfoField]),
    /// 変更があった候補手の一覧。`UPDATE_INTERVAL` 以上の間隔で渡す。`go infinite` の探索で `checkmate` を受信した場合は、すぐに渡す
    Result(&'a AnalysisResult),
}

/// 探索を停止する条件
#[derive(Debug, Clone, Copy)]
pub struct StopRule {
    /// `stop` を送ってから、`bestmove` を待つ時間の上限
    pub grace: Duration,
    /// 探索の時間の上限。`None` は、上限がないことを示す
    pub limit: Option<Duration>,
}

/// 終了した探索
#[derive(Debug)]
pub struct Finished {
    pub engine: ReadyEngine,
    pub end: SearchEnd,
    pub result: AnalysisResult,
    /// `result` に、`Progress::Result` で渡していない変更があるかどうか
    pub has_unsent: bool,
}

/// 探索が終了した理由
#[derive(Debug)]
pub enum SearchEnd {
    BestMove(BestMove),
    /// `go mate` の探索だけが返す
    Checkmate(MateAnswer),
    /// `stop` を送って、応答を受信した。停止する前に探索が完了していた場合を含む
    Stopped {
        by: StoppedBy,
        reply: StopReply,
    },
    /// `stop` に、上限の時間まで応答がない。エンジンは、次の探索を開始できない
    Unanswered(LateAnswer),
    /// `stop` を書き込めなかった、または応答を待っている間にエンジンが終了した
    StopFailed(EngineError),
    /// エンジンの出力が終了した
    EngineEnded,
}

/// 探索を停止した理由
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoppedBy {
    /// `SearchHandle::stop`
    Request,
    /// `StopRule::limit`
    Limit,
}

/// `position` と `go` を送って、探索を開始する。`position` は SFEN で、`moves` と指し手を続けてよい。
///
/// # エラー
///
/// 送れなかった場合に、エンジンと一緒に返す。エンジンを次に使用できるかどうかは、呼び出し側が `error` で判定
/// する。
pub async fn start(
    engine: ReadyEngine,
    position: &str,
    go: GoParams,
    requests: SearchRequests,
) -> Result<RunningSearch, Box<NotStarted>> {
    let on_checkmate = OnCheckmate::of(&go);
    match engine.usi().search(position, go).await {
        Ok(lines) => Ok(RunningSearch {
            engine,
            lines,
            requests,
            on_checkmate,
        }),
        Err(error) => Err(Box::new(NotStarted { engine, error })),
    }
}

impl RunningSearch {
    /// 探索が終了するまで行を受信して、途中経過を `on_progress` に渡す。
    pub async fn finish(self, rule: StopRule, mut on_progress: impl FnMut(Progress)) -> Finished {
        let Self {
            engine,
            mut lines,
            mut requests,
            on_checkmate,
        } = self;
        let started = Instant::now();
        let mut result = AnalysisResult::default();
        let mut pace = Pace::default();
        let end = loop {
            let line = tokio::select! {
                biased;
                () = requests.stop.cancelled() => {
                    break stop(&engine, lines, StoppedBy::Request, rule.grace).await;
                }
                Some(reply) = requests.ponderhits.recv() => {
                    let _ = reply.send(engine.usi().ponderhit(&lines).await);
                    continue;
                }
                () = pace.held_due() => {
                    pace.sent();
                    on_progress(Progress::Result(&result));
                    continue;
                }
                line = lines.next() => line,
                () = until(rule.limit.map(|limit| started + limit)) => {
                    log::warn!(target: LOGT, "the search ran past {:?}; stopping it", rule.limit);
                    break stop(&engine, lines, StoppedBy::Limit, rule.grace).await;
                }
            };
            match line {
                Some(SearchLine::Info(fields)) => {
                    on_progress(Progress::Info(&fields));
                    if apply(&fields, &mut result) && pace.offer() {
                        on_progress(Progress::Result(&result));
                    }
                }
                Some(SearchLine::Checkmate(answer)) => match on_checkmate {
                    OnCheckmate::End => break SearchEnd::Checkmate(answer),
                    OnCheckmate::Record => {
                        result.mate_sequence = Some(match answer {
                            MateAnswer::Answer(Checkmate::Mate(moves)) => moves,
                            MateAnswer::Answer(_) | MateAnswer::Unreadable(_) => Vec::new(),
                        });
                        pace.sent();
                        on_progress(Progress::Result(&result));
                    }
                    OnCheckmate::Ignore => {}
                },
                Some(SearchLine::BestMove(best)) => break SearchEnd::BestMove(best),
                None => break SearchEnd::EngineEnded,
            }
        };
        Finished {
            engine,
            end,
            result,
            has_unsent: pace.is_holding,
        }
    }
}

async fn stop(
    engine: &ReadyEngine,
    lines: SearchLines,
    by: StoppedBy,
    grace: Duration,
) -> SearchEnd {
    match engine.usi().stop(lines, grace).await {
        StopAnswer::Answered(reply) => SearchEnd::Stopped { by, reply },
        StopAnswer::Unanswered(late) => {
            log::warn!(target: LOGT, "stop: no answer within {grace:?}");
            SearchEnd::Unanswered(late)
        }
        StopAnswer::Unreachable(error) => SearchEnd::StopFailed(error),
    }
}

async fn until(at: Option<Instant>) {
    match at {
        Some(at) => tokio::time::sleep_until(at).await,
        None => std::future::pending().await,
    }
}

/// 途中経過を渡す時刻を決定する状態。間隔の間の変更は、最新の1つだけを、間隔が経過した時点で渡す
#[derive(Debug, Default)]
struct Pace {
    last_sent: Option<Instant>,
    is_holding: bool,
}

impl Pace {
    /// 変更があったことを記録して、すぐに渡す場合に真を返す。偽の場合は、`held_due` が完了した時点で渡す。
    fn offer(&mut self) -> bool {
        let is_early = self
            .last_sent
            .is_some_and(|sent| Instant::now() < sent + UPDATE_INTERVAL);
        if is_early {
            self.is_holding = true;
        } else {
            self.sent();
        }
        !is_early
    }

    fn sent(&mut self) {
        self.last_sent = Some(Instant::now());
        self.is_holding = false;
    }

    async fn held_due(&self) {
        until(
            self.last_sent
                .filter(|_| self.is_holding)
                .map(|sent| sent + UPDATE_INTERVAL),
        )
        .await;
    }
}

/// `info` の行の候補手の順位を返す。`multipv` がない行は1である。
pub fn rank(fields: &[InfoField]) -> u32 {
    let multipv = fields.iter().find_map(|field| match field {
        InfoField::MultiPv(rank) => Some(saturating_u32(*rank)),
        _ => None,
    });
    multipv.unwrap_or(1)
}

/// 1行の `info` を `result` に反映して、候補手を変更した場合に真を返す。行にない項目は、前の値のままになる。
fn apply(fields: &[InfoField], result: &mut AnalysisResult) -> bool {
    let changes = fields.iter().any(|field| {
        matches!(
            field,
            InfoField::Depth(_)
                | InfoField::Nodes(_)
                | InfoField::Time(_)
                | InfoField::Pv(_)
                | InfoField::Score(_)
        )
    });
    let rank = rank(fields);
    if !changes || !(1..=MAX_CANDIDATES).contains(&rank) {
        return false;
    }
    let is_from_book = fields.contains(&InfoField::Nodes(0));
    let candidate = candidate(result, rank);
    for field in fields {
        match field {
            InfoField::Depth(depth) => candidate.depth = Some(saturating_u32(*depth)),
            InfoField::Nodes(nodes) => candidate.nodes = Some(*nodes),
            InfoField::Time(time) => {
                candidate.time_ms = Some(u64::try_from(time.as_millis()).unwrap_or(u64::MAX));
            }
            InfoField::Pv(moves) => {
                candidate.pv_line = moves.iter().take(MAX_PV).cloned().collect();
                candidate.first_move = moves.first().cloned();
                candidate.from_book = is_from_book;
            }
            InfoField::Score(score) => candidate.evaluation = Some(evaluation(score)),
            _ => {}
        }
    }
    true
}

/// 順位が `rank` の候補手を返す。ない場合は、順位の昇順の位置に加える。
fn candidate(result: &mut AnalysisResult, rank: u32) -> &mut AnalysisCandidate {
    let candidates = &mut result.candidates;
    let at = candidates.partition_point(|candidate| candidate.rank < rank);
    if candidates.get(at).is_none_or(|found| found.rank != rank) {
        let empty = AnalysisCandidate {
            rank,
            first_move: None,
            pv_line: Vec::new(),
            evaluation: None,
            depth: None,
            nodes: None,
            time_ms: None,
            from_book: false,
        };
        candidates.insert(at, empty);
    }
    &mut candidates[at]
}

fn evaluation(score: &Score) -> Evaluation {
    let (value, kind) = match score.value {
        ScoreValue::Cp(cp) => (saturating_i32(cp), EvaluationKind::Centipawn),
        ScoreValue::Mate(plies) => {
            let plies = saturating_i32(plies);
            (plies, EvaluationKind::MateInMoves(plies))
        }
        ScoreValue::MateWinning => (1, EvaluationKind::MateUnknown(true)),
        ScoreValue::MateLosing => (-1, EvaluationKind::MateUnknown(false)),
    };
    Evaluation { value, kind }
}

fn saturating_u32(n: u64) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn saturating_i32(n: i64) -> i32 {
    i32::try_from(n).unwrap_or(if n < 0 { i32::MIN } else { i32::MAX })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info(line: &str) -> Vec<InfoField> {
        match line.parse() {
            Ok(oxshogi_usi::EngineCommand::Info(fields)) => fields,
            other => panic!("{line}: {other:?}"),
        }
    }

    fn fold(lines: &[&str]) -> AnalysisResult {
        let mut result = AnalysisResult::default();
        for line in lines {
            apply(&info(line), &mut result);
        }
        result
    }

    #[test]
    fn only_a_line_about_a_candidate_is_a_change() {
        let mut result = AnalysisResult::default();
        for line in ["info string loaded", "info currmove 7g7f", "info nps 100"] {
            assert!(!apply(&info(line), &mut result), "{line}");
        }
        assert!(result.candidates.is_empty());
        assert!(apply(&info("info depth 1"), &mut result));
    }

    #[test]
    fn lines_are_folded_by_rank_and_keep_what_they_do_not_say() {
        let result = fold(&[
            "info depth 3 multipv 2 score mate -3 pv 2g2f",
            "info depth 4 score cp 85 nodes 120 time 15 pv 7g7f 3c3d",
            "info depth 5",
        ]);
        let ranks: Vec<u32> = result.candidates.iter().map(|c| c.rank).collect();
        assert_eq!(ranks, [1, 2]);
        let [first, second] = &result.candidates[..] else {
            panic!("{result:?}");
        };
        assert_eq!(first.depth, Some(5));
        assert_eq!((first.nodes, first.time_ms), (Some(120), Some(15)));
        assert_eq!(first.first_move.as_deref(), Some("7g7f"));
        assert_eq!(first.pv_line, ["7g7f", "3c3d"]);
        assert_eq!(second.depth, Some(3));
    }

    #[test]
    fn every_kind_of_score_has_its_value() {
        let huge = format!("info score cp {}", i64::from(i32::MAX) + 1);
        let tiny = format!("info score cp {}", i64::from(i32::MIN) - 1);
        for (line, value, kind) in [
            ("info score cp 85", 85, "Centipawn"),
            ("info score mate -3", -3, "MateInMoves(-3)"),
            ("info score mate +", 1, "MateUnknown(true)"),
            ("info score mate -", -1, "MateUnknown(false)"),
            (&huge, i32::MAX, "Centipawn"),
            (&tiny, i32::MIN, "Centipawn"),
        ] {
            let result = fold(&[line]);
            let evaluation = result.candidates[0].evaluation.as_ref().expect("評価値");
            assert_eq!(evaluation.value, value, "{line}");
            assert_eq!(format!("{:?}", evaluation.kind), kind, "{line}");
        }
    }

    #[test]
    fn a_candidate_is_from_the_book_while_its_last_line_has_no_nodes() {
        let book = "info nodes 0 score cp 40 pv 7g7f";
        let from_book = |lines: &[&str]| fold(lines).candidates[0].from_book;
        assert!(from_book(&[book]));
        assert!(from_book(&[book, "info depth 9 nodes 500"]));
        assert!(!from_book(&[book, "info depth 9 nodes 500 pv 2g2f"]));
        assert!(!from_book(&[book, "info depth 9 pv 2g2f"]));
        let searched = fold(&[book, "info depth 9 pv 2g2f"]);
        assert_eq!(searched.candidates[0].nodes, Some(0));
        assert!(searched.candidates[0].evaluation.is_some());
    }

    #[test]
    fn the_result_does_not_grow_past_its_limits() {
        let mut result = AnalysisResult::default();
        for rank in [0_u64, 1, 600, 601, 5_000_000_000] {
            let changed = apply(&info(&format!("info multipv {rank} depth 1")), &mut result);
            assert_eq!(changed, (1..=600).contains(&rank), "{rank}");
        }
        assert_eq!(result.candidates.len(), 2);
        let long = format!("info pv{}", " 7g7f".repeat(2_001));
        assert_eq!(fold(&[&long]).candidates[0].pv_line.len(), 2_000);
    }
}

#[cfg(unix)]
#[cfg(test)]
mod with_engine {
    use oxshogi_usi::MateLimit;

    use super::*;
    use crate::engine::engines::script::{until, ScriptEngine, LONG};
    use crate::engine::engines::Purpose;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const RULE: StopRule = StopRule {
        grace: Duration::from_millis(300),
        limit: None,
    };

    fn infinite() -> GoParams {
        GoParams {
            infinite: true,
            ..GoParams::default()
        }
    }

    fn mate() -> GoParams {
        GoParams {
            mate: Some(MateLimit::Infinite),
            ..GoParams::default()
        }
    }

    struct Seen {
        finished: Finished,
        /// `Progress::Result` で受信した、1位の候補手の `depth` と時刻
        updates: Vec<(Option<u32>, Instant)>,
        lines: usize,
    }

    /// `usi` への応答は `ScriptEngine` と同じエンジンで、1回の探索を最後まで実行する。`stop_after` の後に停止する。
    async fn search(
        cases: &str,
        go: GoParams,
        rule: StopRule,
        stop_after: Option<Duration>,
    ) -> (ScriptEngine, Seen) {
        let script = ScriptEngine::new("search", cases).await;
        let engine = script.ready(&script.spec(Purpose::Analysis, &[])).await;
        let (handle, requests) = SearchHandle::new();
        let running = start(engine, HIRATE, go, requests).await.expect("go");
        if let Some(after) = stop_after {
            tokio::spawn(async move {
                tokio::time::sleep(after).await;
                handle.stop();
            });
        }
        let (mut updates, mut lines) = (Vec::new(), 0);
        let finishing = running.finish(rule, |progress| match progress {
            Progress::Info(_) => lines += 1,
            Progress::Result(result) => {
                let depth = result.candidates.first().and_then(|c| c.depth);
                updates.push((depth, Instant::now()));
            }
        });
        let finished = tokio::time::timeout(LONG, finishing).await;
        let finished = finished.expect("終了しない");
        let seen = Seen {
            finished,
            updates,
            lines,
        };
        (script, seen)
    }

    #[tokio::test]
    async fn many_lines_become_few_updates_and_the_last_one_arrives() {
        let many =
            "go*) i=1; while [ $i -le 500 ]; do echo \"info depth $i pv 7g7f\"; i=$((i+1)); done;;";
        let stop_after = Some(Duration::from_millis(600));
        let (_script, seen) = search(many, infinite(), RULE, stop_after).await;
        assert_eq!(seen.lines, 500);
        assert!((2..10).contains(&seen.updates.len()), "{:?}", seen.updates);
        assert_eq!(seen.updates.last().expect("途中経過").0, Some(500));
        for pair in seen.updates.windows(2) {
            assert!(pair[1].1 - pair[0].1 >= UPDATE_INTERVAL);
        }
        assert!(!seen.finished.has_unsent);
        assert!(matches!(
            seen.finished.end,
            SearchEnd::Stopped {
                by: StoppedBy::Request,
                reply: StopReply::BestMove
            }
        ));
        assert!(seen.finished.engine.usi().is_idle());
    }

    #[tokio::test]
    async fn bestmove_ends_the_search_and_says_whether_an_update_was_held() {
        let cases =
            "go*) echo 'info depth 1'; echo 'info depth 2'; echo 'bestmove 7g7f ponder 3c3d';;";
        let (_script, seen) = search(cases, infinite(), RULE, None).await;
        assert_eq!(seen.updates.len(), 1);
        assert!(seen.finished.has_unsent);
        assert_eq!(seen.finished.result.candidates[0].depth, Some(2));
        let SearchEnd::BestMove(BestMove::Move { best, ponder }) = seen.finished.end else {
            panic!("{:?}", seen.finished.end);
        };
        assert_eq!((best.as_str(), ponder.as_deref()), ("7g7f", Some("3c3d")));
    }

    #[tokio::test]
    async fn checkmate_ends_only_a_mate_search() {
        let cases = "go*) echo 'info depth 1'; echo 'checkmate G*5b'; echo 'bestmove 7g7f';;";
        let (_script, seen) = search(cases, infinite(), RULE, None).await;
        assert!(matches!(seen.finished.end, SearchEnd::BestMove(_)));
        let moves = seen.finished.result.mate_sequence;
        assert_eq!(moves, Some(vec!["G*5b".to_string()]));
        assert_eq!(seen.updates.len(), 2, "`checkmate` は間隔を空けないで渡す");

        let (_script, seen) = search(cases, mate(), RULE, None).await;
        assert!(matches!(
            seen.finished.end,
            SearchEnd::Checkmate(MateAnswer::Answer(Checkmate::Mate(_)))
        ));
        assert_eq!(seen.finished.result.mate_sequence, None);

        let for_a_move = GoParams::default();
        let (_script, seen) = search(cases, for_a_move, RULE, None).await;
        assert!(matches!(seen.finished.end, SearchEnd::BestMove(_)));
        assert_eq!(seen.updates.len(), 1);
        assert_eq!(seen.finished.result.mate_sequence, None);
    }

    #[tokio::test]
    async fn every_way_a_stop_can_fail_is_told_apart() {
        let soon = Some(Duration::from_millis(50));
        let (_script, seen) = search("stop) ;;", infinite(), RULE, soon).await;
        assert!(matches!(seen.finished.end, SearchEnd::Unanswered(_)));
        let (_script, seen) = search("stop) exit 0;;", infinite(), RULE, soon).await;
        assert!(matches!(seen.finished.end, SearchEnd::StopFailed(_)));
        let (_script, seen) = search("go*) exit 0;;", infinite(), RULE, None).await;
        assert!(matches!(seen.finished.end, SearchEnd::EngineEnded));
        let limited = StopRule {
            limit: Some(Duration::from_millis(50)),
            ..RULE
        };
        let (_script, seen) = search("", mate(), limited, None).await;
        assert!(matches!(
            seen.finished.end,
            SearchEnd::Stopped {
                by: StoppedBy::Limit,
                ..
            }
        ));
    }

    #[tokio::test]
    async fn an_engine_that_could_not_start_a_search_is_returned() {
        let script = ScriptEngine::new("search-refused", "").await;
        let engine = script.ready(&script.spec(Purpose::Analysis, &[])).await;
        let (_handle, requests) = SearchHandle::new();
        let refused = start(engine, "not a sfen", infinite(), requests).await;
        let refused = refused.expect_err("開始した");
        assert!(matches!(refused.error, EngineError::InvalidState(_)));
        assert!(refused.engine.usi().is_idle());
    }

    #[tokio::test]
    async fn ponderhit_reaches_a_running_search_and_not_an_ended_one() {
        let script =
            ScriptEngine::new("search-ponderhit", "ponderhit) echo 'bestmove 7g7f';;").await;
        let engine = script
            .ready(&script.spec(Purpose::Game { ponder: true }, &[]))
            .await;
        let ponder = GoParams {
            ponder: true,
            ..infinite()
        };
        let (handle, requests) = SearchHandle::new();
        let running = start(engine, HIRATE, ponder, requests).await.expect("go");
        let (finished, hit) = tokio::join!(running.finish(RULE, |_| {}), handle.ponderhit());
        hit.expect("ponderhit");
        assert!(matches!(finished.end, SearchEnd::BestMove(_)));
        handle.ponderhit().await.expect("終了した探索");
        until("ponderhit", || script.count("ponderhit") == 1).await;
    }
}
