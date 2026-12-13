//! `info` 行を候補手の一覧（`AnalysisResult`）へ集約し、途中経過を送る間隔を決める。
//!
//! 検討（`analyzer` の2か所）、詰み探索（`mate_search`）、対局（`game::search`）の4か所が同じ関数を呼ぶ。
//! 集約の仕方を2つ持たないためにここへ置く。ここを変えると、3つの機能の候補手が同時に変わる。

use std::time::Duration;

use oxshogi_usi::{InfoField, Score, ScoreValue};
use tokio::time::Instant;

use crate::engine::types::{AnalysisCandidate, AnalysisResult, Evaluation, EvaluationKind};

/// `info` 行を解析結果へ集約する。
///
/// 検討・詰み探索・対局で同じ形の読み筋を出す。**呼ぶ所ごとに別々に組み立てない。**
/// 1か所だけ直すと、同じエンジンの同じ出力が画面の場所によって違って見える。
///
/// `multipv` の無い行は rank 1 に入る。集約した後、`candidates` を rank の昇順に並べる。
///
/// `pv` のある行は、その読み筋の `from_book` を書き直す（行が `nodes 0` を持てば真）。
/// `pv` の無い行（`info depth 11` のような途中経過）は書き直さない。
///
/// 候補手を変えたら真を返す。`info string`・`currmove`・`nps` だけの行は何も変えない
pub fn apply_info_params(info_params: &[InfoField], result: &mut AnalysisResult) -> bool {
    let changes = info_params.iter().any(|info| {
        matches!(
            info,
            InfoField::Depth(_)
                | InfoField::Nodes(_)
                | InfoField::Time(_)
                | InfoField::Pv(_)
                | InfoField::Score(_)
        )
    });
    if !changes {
        return false;
    }
    let rank = extract_rank(info_params);
    let from_book = info_params
        .iter()
        .any(|info| matches!(info, InfoField::Nodes(0)));

    for info in info_params {
        match info {
            InfoField::Depth(depth) => {
                let c = get_or_create_candidate(result, rank);
                c.depth = Some(saturating_u32(*depth));
            }
            InfoField::Nodes(nodes) => {
                let c = get_or_create_candidate(result, rank);
                c.nodes = Some(*nodes);
            }
            InfoField::Time(time) => {
                let c = get_or_create_candidate(result, rank);
                c.time_ms = Some(time.as_millis() as u64);
            }
            InfoField::Pv(moves) => {
                let c = get_or_create_candidate(result, rank);
                c.pv_line = moves.clone();
                c.first_move = moves.first().cloned();
                c.from_book = from_book;
            }
            InfoField::Score(score) => {
                let eval = map_score_to_evaluation(score);
                let c = get_or_create_candidate(result, rank);
                c.evaluation = Some(eval);
            }
            _ => {}
        }
    }
    result.candidates.sort_by_key(|c| c.rank);
    true
}

/// 途中経過をフロントへ送る間隔。
///
/// エンジンは1秒に数十〜数百の `info` 行を出す。行ごとに候補手を複製して送ると、フロントは
/// 80ms ごとにまとめて反映する（`useResultFlush.ts`）ので、間の行は IPC で届いて解かれた後に捨てられる
pub const UPDATE_INTERVAL: Duration = Duration::from_millis(100);

/// 途中経過を間引く。間隔の中で届いた更新は溜め、間隔が空いたら最新の1つだけを送る。
///
/// **溜めた更新は、次の行を待たずに送る**（`held_due`）。深く読んでいる間のエンジンは何秒も黙るので、
/// 次の行が来たときに送る形では、最後の更新が何秒も画面に出ない
#[derive(Debug)]
pub struct UpdatePacer {
    interval: Duration,
    last_sent: Option<Instant>,
    held: bool,
}

impl UpdatePacer {
    pub fn new(interval: Duration) -> Self {
        Self {
            interval,
            last_sent: None,
            held: false,
        }
    }

    /// 更新が届いた。いま送るなら真（送ったものとして数える）。偽なら溜めて、`held_due` が送る時を知らせる
    pub fn offer(&mut self) -> bool {
        let now = Instant::now();
        if self
            .last_sent
            .is_some_and(|sent| now < sent + self.interval)
        {
            self.held = true;
            return false;
        }
        self.sent_at(now);
        true
    }

    /// 溜めた更新を送る時まで待つ。溜めていなければ返らない（`select!` の分岐に置く）
    pub async fn held_due(&self) {
        match (self.held, self.last_sent) {
            (true, Some(sent)) => tokio::time::sleep_until(sent + self.interval).await,
            _ => std::future::pending().await,
        }
    }

    /// 溜めた更新を送った（`held_due` が返った後と、終わる前に送り切ったとき）
    pub fn flushed(&mut self) {
        self.sent_at(Instant::now());
    }

    /// 送っていない更新を溜めているか
    pub fn is_holding(&self) -> bool {
        self.held
    }

    fn sent_at(&mut self, now: Instant) {
        self.last_sent = Some(now);
        self.held = false;
    }
}

/// `multipv` の番号を返す。無ければ 1
pub fn extract_rank(info_params: &[InfoField]) -> u32 {
    for info in info_params {
        if let InfoField::MultiPv(r) = info {
            return saturating_u32(*r);
        }
    }
    1
}

/// `u32` に入らない数は `u32::MAX` にする（深さと `multipv` は画面の型が `u32`）
fn saturating_u32(n: u64) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// `i32` に入らない評価値は端に寄せる（画面の型が `i32`）。手数の詰みも同じ
fn saturating_i32(n: i64) -> i32 {
    i32::try_from(n).unwrap_or(if n < 0 { i32::MIN } else { i32::MAX })
}

/// `rank` の読み筋を返す。無ければ空の読み筋を末尾に足して返す
fn get_or_create_candidate(result: &mut AnalysisResult, rank: u32) -> &mut AnalysisCandidate {
    if let Some(idx) = result.candidates.iter().position(|c| c.rank == rank) {
        return &mut result.candidates[idx];
    }

    result.candidates.push(AnalysisCandidate {
        rank,
        first_move: None,
        pv_line: Vec::new(),
        evaluation: None,
        depth: None,
        nodes: None,
        time_ms: None,
        from_book: false,
    });

    let last = result.candidates.len() - 1;
    &mut result.candidates[last]
}

/// `score` の値を評価値にする。上界・下界（`bound`）は捨てる
fn map_score_to_evaluation(score: &Score) -> Evaluation {
    match score.value {
        ScoreValue::Cp(cp) => Evaluation {
            value: saturating_i32(cp),
            kind: EvaluationKind::Centipawn,
        },
        ScoreValue::Mate(plies) => {
            let plies = saturating_i32(plies);
            Evaluation {
                value: plies,
                kind: EvaluationKind::MateInMoves(plies),
            }
        }
        // 手数の無い詰み（`mate +` / `mate -`）。値は向きだけを ±1 で持つ
        ScoreValue::MateWinning => Evaluation {
            value: 1,
            kind: EvaluationKind::MateUnknown(true),
        },
        ScoreValue::MateLosing => Evaluation {
            value: -1,
            kind: EvaluationKind::MateUnknown(false),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `rank` の読み筋が最後に受けた深さを返す。その読み筋が無いか、深さを受けていなければ `None`
    fn depth_of_rank(result: &AnalysisResult, rank: u32) -> Option<u32> {
        result
            .candidates
            .iter()
            .find(|c| c.rank == rank)
            .and_then(|c| c.depth)
    }

    fn info(line: &str) -> Vec<InfoField> {
        match line.parse::<oxshogi_usi::EngineCommand>().expect("解ける") {
            oxshogi_usi::EngineCommand::Info(params) => params,
            other => panic!("info ではない: {other:?}"),
        }
    }

    /// 候補手を変えない行（`info string`・`currmove`・`nps`）は偽を返し、何も足さない
    #[test]
    fn only_lines_that_change_a_candidate_report_a_change() {
        let mut result = AnalysisResult::default();
        for line in [
            "info string evaluating",
            "info currmove 7g7f",
            "info nps 120000",
        ] {
            assert!(!apply_info_params(&info(line), &mut result), "{line}");
        }
        assert!(result.candidates.is_empty());
        assert!(apply_info_params(&info("info depth 1"), &mut result));
    }

    /// 間隔の中の更新は溜め、間隔が空いたら送る。溜めていなければ `held_due` は返らない
    #[tokio::test(start_paused = true)]
    async fn the_pacer_holds_updates_within_the_interval_and_sends_the_last() {
        let mut pacer = UpdatePacer::new(UPDATE_INTERVAL);
        assert!(pacer.offer(), "最初の更新はすぐ送る");
        assert!(!pacer.offer(), "間隔の中の更新を送った");
        assert!(!pacer.offer());
        assert!(pacer.is_holding());

        let started = Instant::now();
        pacer.held_due().await;
        assert_eq!(
            started.elapsed(),
            UPDATE_INTERVAL,
            "溜めた更新を間隔の後に送らない"
        );
        pacer.flushed();
        assert!(!pacer.is_holding());

        match tokio::time::timeout(UPDATE_INTERVAL * 10, pacer.held_due()).await {
            Ok(()) => panic!("溜めていないのに送る時が来た"),
            Err(_elapsed) => {}
        }

        tokio::time::advance(UPDATE_INTERVAL).await;
        assert!(pacer.offer(), "間隔が空いた後の更新を溜めた");
    }

    /// `info` 行を MultiPV の番号ごとに集約し、番号の昇順に並べる。
    /// `multipv` の無い行は1本目に入り、行に無い欄は前の値を残す
    #[test]
    fn info_lines_fold_into_candidates_by_rank() {
        let mut result = AnalysisResult::default();
        apply_info_params(
            &info("info multipv 2 depth 12 nodes 3456 time 1500 score mate -3 pv 2g2f 8c8d"),
            &mut result,
        );
        apply_info_params(
            &info("info depth 10 nodes 1234 time 980 score cp 85 pv 7g7f 3c3d 2g2f"),
            &mut result,
        );
        apply_info_params(&info("info depth 11"), &mut result);

        let ranks: Vec<u32> = result.candidates.iter().map(|c| c.rank).collect();
        assert_eq!(ranks, [1, 2]);

        let first = &result.candidates[0];
        assert_eq!(first.depth, Some(11));
        assert_eq!(first.nodes, Some(1234));
        assert_eq!(first.time_ms, Some(980));
        assert_eq!(first.pv_line, ["7g7f", "3c3d", "2g2f"]);
        assert_eq!(first.first_move.as_deref(), Some("7g7f"));
        assert!(matches!(
            first.evaluation,
            Some(Evaluation {
                value: 85,
                kind: EvaluationKind::Centipawn
            })
        ));

        let second = &result.candidates[1];
        assert_eq!(second.depth, Some(12));
        assert!(matches!(
            second.evaluation,
            Some(Evaluation {
                value: -3,
                kind: EvaluationKind::MateInMoves(-3)
            })
        ));

        assert_eq!(depth_of_rank(&result, 1), Some(11));
        assert_eq!(depth_of_rank(&result, 2), Some(12));
        assert_eq!(depth_of_rank(&result, 3), None);
    }

    /// 定跡の行（`nodes 0`）の後に、同じ番号へ探索の行が来た場合の集約を固定する。やねうら王の
    /// `go infinite` では、止めるまで探索の行は来なかった（実測）。来るエンジンと設定を仮定している。
    /// 集約は番号ごとに欄を上書きするだけで、番号も欄も消さない。探索が出さない番号（MultiPV より
    /// 大きい番号）と、探索の行に無い欄は、定跡の行の値のまま残る。
    ///
    /// 入力は、やねうら王 V9.90 開発版で定跡にある局面を測った値（定跡の行は `nodes 0`・`depth 40`、
    /// MultiPV 3 でも番号が3を超える）に合わせて組んだもので、エンジンの出力をそのまま写したものではない
    #[test]
    fn search_lines_after_book_lines_leave_book_values_where_the_search_says_nothing() {
        let mut result = AnalysisResult::default();
        for (rank, mv) in [(1, "7g7f"), (2, "2g2f"), (3, "5g5f"), (4, "1g1f")] {
            apply_info_params(
                &info(&format!(
                    "info depth 40 score cp 0 nodes 0 time 0 multipv {rank} pv {mv}"
                )),
                &mut result,
            );
        }
        for (rank, mv) in [(1, "2g2f"), (2, "7g7f"), (3, "6i7h")] {
            apply_info_params(
                &info(&format!(
                    "info depth 10 score cp 30 nodes 12345 time 100 multipv {rank} pv {mv} 8c8d"
                )),
                &mut result,
            );
        }
        apply_info_params(
            &info("info depth 11 score cp 25 multipv 2 pv 7g7f 3c3d"),
            &mut result,
        );

        let ranks: Vec<u32> = result.candidates.iter().map(|c| c.rank).collect();
        assert_eq!(ranks, [1, 2, 3, 4], "定跡の4本目は探索が出さなくても残る");

        let first = &result.candidates[0];
        assert_eq!(first.depth, Some(10));
        assert_eq!(first.nodes, Some(12345));
        assert_eq!(first.pv_line, ["2g2f", "8c8d"]);

        let second = &result.candidates[1];
        assert_eq!(second.depth, Some(11));
        assert_eq!(
            second.nodes,
            Some(12345),
            "nodes の無い探索の行は、前の探索の行の値を残す"
        );

        let fourth = &result.candidates[3];
        assert_eq!(fourth.depth, Some(40));
        assert_eq!(fourth.nodes, Some(0));
        assert_eq!(fourth.time_ms, Some(0));
        assert_eq!(fourth.pv_line, ["1g1f"]);
    }

    /// 定跡の行の直後に、`nodes` の無い探索の行が来ると、`nodes 0` が残る
    #[test]
    fn a_search_line_without_nodes_keeps_the_book_line_nodes() {
        let mut result = AnalysisResult::default();
        apply_info_params(
            &info("info depth 40 score cp 0 nodes 0 multipv 1 pv 7g7f"),
            &mut result,
        );
        apply_info_params(
            &info("info depth 5 score cp 40 multipv 1 pv 2g2f"),
            &mut result,
        );

        let only = &result.candidates[0];
        assert_eq!(only.depth, Some(5));
        assert_eq!(only.nodes, Some(0));
        assert_eq!(only.pv_line, ["2g2f"]);
    }

    /// 定跡の行（`nodes 0`）から出た読み筋は `from_book` が真になり、同じ番号に探索の行が来たら偽に戻る。
    /// 探索が出さない番号は、真のまま残る
    #[test]
    fn a_candidate_is_from_book_while_its_last_pv_line_has_zero_nodes() {
        let mut result = AnalysisResult::default();
        apply_info_params(
            &info("info depth 40 score cp 0 nodes 0 time 0 multipv 1 pv 7g7f"),
            &mut result,
        );
        apply_info_params(
            &info("info depth 40 score cp 0 nodes 0 time 0 multipv 2 pv 2g2f"),
            &mut result,
        );
        assert!(result.candidates.iter().all(|c| c.from_book));

        apply_info_params(&info("info depth 11"), &mut result);
        assert!(
            result.candidates[0].from_book,
            "読み筋の無い行は from_book を変えない"
        );

        apply_info_params(
            &info("info depth 10 score cp 30 nodes 12345 time 100 multipv 1 pv 2g2f 8c8d"),
            &mut result,
        );
        assert!(!result.candidates[0].from_book);
        assert!(result.candidates[1].from_book);
    }

    /// `nodes` を書かない探索の行は定跡の行ではない
    #[test]
    fn a_pv_line_without_nodes_is_not_from_book() {
        let mut result = AnalysisResult::default();
        apply_info_params(
            &info("info depth 40 score cp 0 nodes 0 multipv 1 pv 7g7f"),
            &mut result,
        );
        apply_info_params(
            &info("info depth 5 score cp 40 multipv 1 pv 2g2f"),
            &mut result,
        );

        assert!(!result.candidates[0].from_book);
    }

    /// 手数の分からない詰みは符号だけを持つ
    #[test]
    fn a_mate_without_a_distance_keeps_only_its_sign() {
        let mut result = AnalysisResult::default();
        apply_info_params(&info("info score mate - pv 8h2b+"), &mut result);
        assert!(matches!(
            result.candidates[0].evaluation,
            Some(Evaluation {
                value: -1,
                kind: EvaluationKind::MateUnknown(false)
            })
        ));
    }
}
