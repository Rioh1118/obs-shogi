//! 対局の1回の探索を、開始から終了まで実行するタスク。探索の停止と、停止した探索の結果の判定を隠蔽する。

use std::time::Duration;

use oxshogi_usi::{BestMove, GoParams};
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

use crate::engine::candidates::{apply_info_params, UpdatePacer, UPDATE_INTERVAL};
use crate::engine::protocol::search::{SearchLine, StopAnswer};
use crate::engine::protocol::UsiProtocol;
use crate::engine::types::{AnalysisResult, EngineError};

use super::types::Side;

const LOGT: &str = "obs_shogi::engine::game::search";

/// `stop` を送ってから、`bestmove` を待つ上限
pub(super) const SEARCH_STOP_GRACE: Duration = Duration::from_secs(5);

/// 1回の探索の結果
#[derive(Debug, Clone)]
pub enum SearchOutcome {
    /// 指し手。`ponder` は、エンジンが予測した、相手の次の指し手である
    Move {
        usi: String,
        ponder: Option<String>,
    },
    Resign,
    /// `bestmove win`（入玉宣言）
    DeclareWin,
    /// 取り消しで停止して、`bestmove` を受け取った。エンジンは次の探索を開始できる
    StoppedCleanly,
    /// 取り消しの後に `bestmove` が届かなかったか、`stop` の書き込みが上限の時間を超えた。エンジンは、
    /// 探索中として扱う
    StopTimedOut,
    /// 探索を開始できなかったか、`bestmove` が届く前にエンジンの出力が終了したか、`stop` を送れなかった。
    /// 値は失敗の説明で、長さを制限していない
    Failed(String),
}

/// 探索の種類
#[derive(Debug, Clone)]
pub enum SearchKind {
    /// 手番の対局者の探索
    Search,
    /// 相手の手番の間の探索（`go ponder`）。`ponder_move` は、相手が指すと予測した指し手である
    Ponder { ponder_move: String },
}

/// `run_search` の引数
pub struct SearchRequest {
    pub protocol: UsiProtocol,
    pub side: Side,
    /// 探索の番号。`SearchMessage` に、同じ番号を付ける
    pub req: u64,
    /// `position sfen` の後に送る文字列
    pub position: String,
    pub params: GoParams,
    /// 取り消すと、`stop` を送って探索を停止する
    pub cancel: CancellationToken,
    /// `SearchKind::Ponder` の探索の場合だけ、`PonderHit::pair` の値を設定する
    pub ponderhit: Option<PonderHitAsks>,
}

type PonderHitReply = oneshot::Sender<Result<(), EngineError>>;

pub type PonderHitAsks = oneshot::Receiver<PonderHitReply>;

/// 実行中の先読みの探索に、`ponderhit` を送る値
pub struct PonderHit(oneshot::Sender<PonderHitReply>);

impl PonderHit {
    /// `PonderHit` と、`SearchRequest::ponderhit` に設定する値を返す。
    pub fn pair() -> (Self, PonderHitAsks) {
        let (ask, asks) = oneshot::channel();
        (Self(ask), asks)
    }

    /// `ponderhit` を送って、書き込みが完了するまで待つ。
    ///
    /// 探索が終了済みの場合は、送らないで `Ok` を返す。この場合の結果は、`SearchMessage::Outcome` で届く。
    ///
    /// # エラー
    ///
    /// `ponderhit` を書き込めない場合に返す。
    pub async fn send(self) -> Result<(), EngineError> {
        let (reply, answer) = oneshot::channel();
        if self.0.send(reply).is_err() {
            return Ok(());
        }
        answer.await.unwrap_or(Ok(()))
    }
}

/// `run_search` が送る、探索の途中経過と結果
pub enum SearchMessage {
    /// 途中経過。`info` を受信するたびではなく、間隔を空けて送る
    Info {
        side: Side,
        req: u64,
        result: AnalysisResult,
    },
    /// 探索の結果。1回の探索で、最後に1つだけ送る
    Outcome {
        side: Side,
        req: u64,
        outcome: SearchOutcome,
    },
}

/// 1回の探索を、結果が決定するまで実行する。途中経過と結果は、`tx` に送る。
///
/// 前の探索が終了しているエンジンに対して呼び出す。終了していない場合の結果は `SearchOutcome::Failed` になる。
///
/// `request.cancel` を取り消した場合は、`bestmove` を `SEARCH_STOP_GRACE` まで待ってから返る。
pub async fn run_search(request: SearchRequest, tx: mpsc::UnboundedSender<SearchMessage>) {
    let SearchRequest {
        protocol,
        side,
        req,
        position,
        params,
        cancel,
        mut ponderhit,
    } = request;
    let report = |outcome: SearchOutcome| {
        let _ = tx.send(SearchMessage::Outcome { side, req, outcome });
    };

    let mut search = match protocol.search(position, params).await {
        Ok(search) => search,
        Err(e) => {
            report(SearchOutcome::Failed(format!(
                "failed to start the search: {e}"
            )));
            return;
        }
    };

    let mut result = AnalysisResult::default();
    let mut pacer = UpdatePacer::new(UPDATE_INTERVAL);
    let send_info = |result: &AnalysisResult| {
        let _ = tx.send(SearchMessage::Info {
            side,
            req,
            result: result.clone(),
        });
    };
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            reply = next_ponderhit(&mut ponderhit) => {
                let _ = reply.send(search.ponderhit().await);
            }
            () = pacer.held_due() => {
                pacer.flushed();
                send_info(&result);
            }
            line = search.next_line() => match line {
                Ok(Some(SearchLine::Info(params))) => {
                    if apply_info_params(&params, &mut result) && pacer.offer() {
                        send_info(&result);
                    }
                }
                Ok(Some(SearchLine::BestMove(params))) => {
                    if pacer.is_holding() {
                        send_info(&result);
                    }
                    report(outcome_of(params));
                    return;
                }
                Ok(Some(SearchLine::Checkmate(_))) => {}
                Ok(None) | Err(_) => {
                    report(SearchOutcome::Failed("engine stopped responding".to_string()));
                    return;
                }
            },
        }
    }

    let answer = search.stop(SEARCH_STOP_GRACE).await;
    if let StopAnswer::Unanswered(_) = &answer {
        log::warn!(target: LOGT, "stop: no bestmove within grace side={side:?} req={req}");
    } else {
        log::debug!(target: LOGT, "stop: side={side:?} req={req} answer={answer:?}");
    }
    report(outcome_after_stop(answer));
}

async fn next_ponderhit(asks: &mut Option<PonderHitAsks>) -> PonderHitReply {
    if let Some(waiting) = asks.as_mut() {
        let asked = waiting.await;
        *asks = None;
        if let Ok(reply) = asked {
            return reply;
        }
    }
    std::future::pending().await
}

fn outcome_after_stop(answer: StopAnswer) -> SearchOutcome {
    match answer {
        StopAnswer::Answered(_) => SearchOutcome::StoppedCleanly,
        StopAnswer::Unanswered(_) => SearchOutcome::StopTimedOut,
        StopAnswer::Unreachable(EngineError::Timeout(_)) => SearchOutcome::StopTimedOut,
        StopAnswer::Unreachable(e) => {
            SearchOutcome::Failed(format!("could not stop the search: {e}"))
        }
    }
}

fn outcome_of(best: BestMove) -> SearchOutcome {
    match best {
        BestMove::Move { best, ponder } => SearchOutcome::Move { usi: best, ponder },
        BestMove::Resign => SearchOutcome::Resign,
        BestMove::Win => SearchOutcome::DeclareWin,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stop_answer_does_not_collapse_its_endings() {
        assert!(matches!(
            outcome_after_stop(StopAnswer::Answered(
                crate::engine::protocol::search::StopReply::BestMove
            )),
            SearchOutcome::StoppedCleanly
        ));
        let closed = EngineError::CommunicationFailed("closed".to_string().into());
        assert!(matches!(
            outcome_after_stop(StopAnswer::Unreachable(closed)),
            SearchOutcome::Failed(_)
        ));
    }

    #[test]
    fn waiting_for_the_previous_search_outlasts_a_stop() {
        use crate::engine::protocol::search::PREVIOUS_SEARCH_LIMIT;
        assert!(
            PREVIOUS_SEARCH_LIMIT >= SEARCH_STOP_GRACE * 2,
            "前の探索を待つ上限({PREVIOUS_SEARCH_LIMIT:?})が止めの上限({SEARCH_STOP_GRACE:?})の倍より短い"
        );
    }

    #[test]
    fn a_stop_that_could_not_be_written_in_time_is_an_unanswered_stop() {
        let blocked = EngineError::Timeout("blocked".to_string());
        assert!(matches!(
            outcome_after_stop(StopAnswer::Unreachable(blocked)),
            SearchOutcome::StopTimedOut
        ));
    }
}
