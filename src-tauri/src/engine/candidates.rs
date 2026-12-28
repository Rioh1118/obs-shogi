//! `info` の行を候補手の一覧（`AnalysisResult`）に反映する処理と、途中経過を送る間隔の制御。検討、
//! 詰み探索、対局が使用する。項目ごとの反映の規則を隠蔽する。

use std::time::Duration;

use oxshogi_usi::{InfoField, Score, ScoreValue};
use tokio::time::Instant;

use crate::engine::types::{AnalysisCandidate, AnalysisResult, Evaluation, EvaluationKind};

/// 1行の `info` を `result` に反映して、候補手を変更した場合に真を返す。
///
/// `multipv` がない行は、順位が1の候補手に反映する。行にない項目は、前の値のままになる。`pv` がある行は、
/// 候補手の `from_book` を設定し直す（`nodes 0` がある場合に真）。`candidates` は順位の昇順になる。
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

/// 途中経過をフロントエンドに送る間隔の下限
pub const UPDATE_INTERVAL: Duration = Duration::from_millis(100);

/// 途中経過を送る時刻を決定する状態。間隔の間に届いた更新は、最新の1つだけを、間隔が経過した時点で送る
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

    /// 更新が届いたことを記録する。すぐに送る場合は真を返して、送った時刻を記録する。偽を返した場合は、
    /// `held_due` が完了した時点で送る。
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

    /// 送っていない更新を送る時刻まで待つ。送っていない更新がない場合は完了しない。
    pub async fn held_due(&self) {
        match (self.held, self.last_sent) {
            (true, Some(sent)) => tokio::time::sleep_until(sent + self.interval).await,
            _ => std::future::pending().await,
        }
    }

    /// 送っていない更新を送ったことを記録する。`held_due` が完了した後と、探索の完了の前に送った後に呼び出す。
    pub fn flushed(&mut self) {
        self.sent_at(Instant::now());
    }

    pub fn is_holding(&self) -> bool {
        self.held
    }

    fn sent_at(&mut self, now: Instant) {
        self.last_sent = Some(now);
        self.held = false;
    }
}

pub fn extract_rank(info_params: &[InfoField]) -> u32 {
    for info in info_params {
        if let InfoField::MultiPv(r) = info {
            return saturating_u32(*r);
        }
    }
    1
}

fn saturating_u32(n: u64) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn saturating_i32(n: i64) -> i32 {
    i32::try_from(n).unwrap_or(if n < 0 { i32::MIN } else { i32::MAX })
}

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
