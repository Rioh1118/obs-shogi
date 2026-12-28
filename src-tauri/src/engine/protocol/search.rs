//! 1回の探索の開始、行の受信、停止。停止した後の `bestmove` の待機と、前の探索の行を次の探索から
//! 除外する方法を隠蔽する。

use std::time::Duration;

use oxshogi_usi::{Asked, GoParams, SearchId};
use tokio::sync::{mpsc, oneshot, watch};

#[cfg(test)]
use super::machine::GONE;
use super::machine::{closed_error, usi_position};
use super::{refuse_breaking_field, Input, Request, Status, UsiProtocol, LOGT};
use crate::engine::types::EngineError;
pub use oxshogi_usi::{MateAnswer, SearchLine, StopReply};

/// 探索の停止の結果
#[derive(Debug)]
pub enum StopAnswer {
    /// エンジンが `bestmove`（詰み探索の場合は `checkmate` も）を返した。停止する前に探索が完了していた場合を
    /// 含む。次の探索を開始できる
    Answered(StopReply),
    /// 上限の時間までに `bestmove` が返らなかった。`LateAnswer` で、遅れた `bestmove` を待つことができる。返る
    /// まで、このプロセスは次の探索を開始しない
    Unanswered(LateAnswer),
    /// `stop` を書き込めなかった、または待っている間にエンジンの出力が終了した。`stop` の書き込みが上限を
    /// 超えた場合（`EngineError::Timeout`）を含む
    Unreachable(EngineError),
}

/// `UsiProtocol::search` が、前の探索の `bestmove` を待つ時間の上限
pub const PREVIOUS_SEARCH_LIMIT: Duration = Duration::from_secs(10);

/// 実行中の1回の探索。子プロセスのハンドルを保持する。全部のハンドルをドロップすると、子プロセスを終了させる。
///
/// `bestmove` を受信する前にドロップすると、`stop` を送る。停止は待たない。
pub struct Search {
    protocol: UsiProtocol,
    id: SearchId,
    lines: mpsc::UnboundedReceiver<SearchLine>,
    mate: bool,
    answered: bool,
}

impl std::fmt::Debug for Search {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Search")
            .field("id", &self.id)
            .field("answered", &self.answered)
            .finish_non_exhaustive()
    }
}

impl Search {
    pub(super) fn new(
        protocol: UsiProtocol,
        id: SearchId,
        lines: mpsc::UnboundedReceiver<SearchLine>,
        mate: bool,
    ) -> Self {
        Self {
            protocol,
            id,
            lines,
            mate,
            answered: false,
        }
    }
}

impl UsiProtocol {
    /// `position` と `go` を送って、探索を開始する。`position` は SFEN で、`moves` と指し手を続けてよい。
    ///
    /// 前の探索が終了していない場合は、`PREVIOUS_SEARCH_LIMIT` まで待つ。書き込みが完了した時点で返る。
    /// 途中で future をドロップすると、開始した探索に `stop` を送る。
    ///
    /// # エラー
    ///
    /// `readyok` の前、前の探索が上限の時間までに終了しない場合、`position` を読み取れない場合は、何も
    /// 書き込まないで `EngineError::InvalidState` を返す。書き込みの失敗と、終了したプロセスも返す。
    pub async fn search(&self, position: String, params: GoParams) -> Result<Search, EngineError> {
        let mut status = self.handle.status.clone();
        let previous_ended = status.wait_for(|status| !status.searching || status.end.is_some());
        match tokio::time::timeout(PREVIOUS_SEARCH_LIMIT, previous_ended).await {
            Ok(_) => {}
            Err(_) => log::warn!(
                target: LOGT,
                "search: the previous search did not end within {PREVIOUS_SEARCH_LIMIT:?}"
            ),
        }

        refuse_breaking_field("a position", &position)?;
        let position = usi_position(&position)?;
        let (search, written) = self
            .handle
            .ask(|reply| Request::Search {
                position,
                params,
                reply,
            })
            .await?;
        self.handle.finish(written).await?;
        Ok(search)
    }
}

impl Search {
    /// 次の行を待って返す。`bestmove`（詰み探索の場合は `checkmate`）を返した後は `Ok(None)` を返す。
    ///
    /// 途中で future をドロップしても、行は失われないので、`select!` で使用できる。
    ///
    /// # エラー
    ///
    /// `bestmove` の前にプロセスが終了した場合に、終了の理由ごとに異なる文のエラーを返す。
    pub async fn next_line(&mut self) -> Result<Option<SearchLine>, EngineError> {
        if self.answered {
            return Ok(None);
        }
        match self.lines.recv().await {
            Some(line) => {
                self.answered = match line {
                    SearchLine::BestMove(_) => true,
                    SearchLine::Checkmate(_) => self.mate,
                    SearchLine::Info(_) => false,
                };
                Ok(Some(line))
            }
            None => Err(self.protocol.handle.closed_reason().await),
        }
    }

    /// `ponderhit` を送って、先読みを指し手の探索にする。
    ///
    /// # エラー
    ///
    /// 先読みではない探索と、`bestmove` を返した探索には `EngineError::InvalidState` を返す。
    pub async fn ponderhit(&mut self) -> Result<(), EngineError> {
        let id = self.id;
        let handle = &self.protocol.handle;
        let ((), written) = handle.ask(|reply| Request::Ponderhit { id, reply }).await?;
        handle.finish(written).await
    }

    /// `stop` を送って、`bestmove`（詰み探索の場合は `checkmate` も）を `limit` まで待つ。
    ///
    /// 停止した探索の `info` は受信できない。途中で future をドロップしても、`stop` は送られる。
    pub async fn stop(self, limit: Duration) -> StopAnswer {
        if self.answered {
            return StopAnswer::Answered(StopReply::AlreadyAnswered);
        }
        let id = self.id;
        let handle = &self.protocol.handle;
        let (answer, mut answered) = oneshot::channel();
        let written = match handle
            .ask(|reply| Request::Stop { id, answer, reply })
            .await
        {
            Ok((Asked::Waiting(()), written)) => written,
            Ok((Asked::Done(()), _nothing_written)) => {
                return StopAnswer::Answered(StopReply::AlreadyAnswered)
            }
            Err(e) => return StopAnswer::Unreachable(e),
        };
        let sent = handle.finish(written).await;
        log::debug!(target: LOGT, "search: stop -> {sent:?}");
        if let Err(e) = sent {
            return StopAnswer::Unreachable(e);
        }
        match tokio::time::timeout(limit, &mut answered).await {
            Ok(Ok(Ok(reply))) => StopAnswer::Answered(reply),
            Ok(Ok(Err(e))) => StopAnswer::Unreachable(e),
            Ok(Err(_)) => StopAnswer::Unreachable(handle.cannot_reach()),
            Err(_) => StopAnswer::Unanswered(LateAnswer {
                answer: answered,
                status: handle.status.clone(),
            }),
        }
    }
}

/// `stop` に上限の時間までに返らなかった `bestmove` を待つ値。この値を保持していても、全部のハンドルをドロップすると、
/// 子プロセスが終了する
pub struct LateAnswer {
    answer: oneshot::Receiver<Result<StopReply, EngineError>>,
    status: watch::Receiver<Status>,
}

impl std::fmt::Debug for LateAnswer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LateAnswer").finish_non_exhaustive()
    }
}

impl LateAnswer {
    /// 遅れた `bestmove` を待つ。上限の時間はない。
    ///
    /// # エラー
    ///
    /// `bestmove` の前にプロセスが終了した場合に、終了の理由を返す。
    pub async fn wait(self) -> Result<(), EngineError> {
        match self.answer.await {
            Ok(answered) => answered.map(|_| ()),
            Err(_) => Err(closed_error(self.status.borrow().unreachable)),
        }
    }
}

impl Drop for Search {
    fn drop(&mut self) {
        if self.answered {
            return;
        }
        let id = self.id;
        let _ = self
            .protocol
            .handle
            .inputs
            .send(Input::Ask(Request::DropSearch { id }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxshogi_usi::{BestMove, Checkmate, InfoField, MateLimit};

    fn infinite() -> GoParams {
        GoParams {
            infinite: true,
            ..GoParams::default()
        }
    }

    #[cfg(unix)]
    mod with_a_process {
        use super::*;
        use crate::engine::protocol::script::spawn_protocol;
        use std::path::Path;
        use std::sync::Arc;

        const ANSWERS_STOP: &str = r#"while read line; do
  echo "$line" >> log
  case "$line" in
    usi) printf 'id name Search\nusiok\n' ;;
    isready) echo readyok ;;
    "go byoyomi"*) printf 'info depth 1 score cp 5 pv 7g7f\nbestmove 7g7f\n' ;;
    "go mate"*) printf 'checkmate nomate\n' ;;
    go*) echo 'info depth 1 score cp 10 pv 2g2f' ;;
    stop) echo 'bestmove 2g2f' ;;
  esac
done"#;

        const IGNORES_STOP: &str = r#"while read line; do
  echo "$line" >> log
  case "$line" in
    isready) echo readyok ;;
  esac
done"#;

        const ANSWERS_STOP_LATE: &str = r#"while read line; do
  echo "$line" >> log
  case "$line" in
    isready) echo readyok ;;
    stop) (sleep 1; echo late >> log; echo 'bestmove 2g2f') & ;;
  esac
done"#;

        const EXITS_ON_STOP: &str = r#"while read line; do
  case "$line" in
    isready) echo readyok ;;
    stop) exit 0 ;;
  esac
done"#;

        async fn ready(dir: &Path, body: &str) -> Arc<UsiProtocol> {
            let protocol = Arc::new(spawn_protocol(dir, body).await);
            protocol.prepare(&[], None, None).await.expect("準備できる");
            protocol
        }

        fn logged(dir: &Path) -> Vec<String> {
            std::fs::read_to_string(dir.join("log"))
                .unwrap_or_default()
                .lines()
                .map(str::to_string)
                .collect()
        }

        async fn wait_logged(dir: &Path, line: &str) -> bool {
            for _ in 0..500 {
                if logged(dir).iter().any(|l| l == line) {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            false
        }

        fn startpos() -> String {
            crate::engine::protocol::machine::HIRATE.to_string()
        }

        #[tokio::test]
        async fn lines_come_in_order_and_end_at_bestmove() {
            let dir = test_support::dir::temp_dir("search-lines");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            let mut search = protocol
                .search(
                    startpos(),
                    GoParams {
                        byoyomi: Some(Duration::from_secs(1)),
                        ..GoParams::default()
                    },
                )
                .await
                .expect("書ける");

            assert!(matches!(
                search.next_line().await,
                Ok(Some(SearchLine::Info(ref params))) if params.contains(&InfoField::Pv(vec!["7g7f".to_string()]))
            ));
            assert!(matches!(
                search.next_line().await,
                Ok(Some(SearchLine::BestMove(BestMove::Move { best: ref m, ponder: None }))) if m == "7g7f"
            ));
            let after = tokio::time::timeout(Duration::from_secs(1), search.next_line())
                .await
                .expect("`bestmove` の後も行を待っている");
            assert!(matches!(after, Ok(None)), "{after:?}");

            assert!(matches!(
                search.stop(Duration::from_secs(1)).await,
                StopAnswer::Answered(_)
            ));
            protocol.new_game().await.expect("書ける");
            assert!(wait_logged(&dir, "usinewgame").await);
            assert!(
                !logged(&dir).iter().any(|l| l == "stop"),
                "{:?}",
                logged(&dir)
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_checkmate_line_is_passed_on() {
            let dir = test_support::dir::temp_dir("search-checkmate");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            let mut search = protocol
                .search(
                    startpos(),
                    GoParams {
                        mate: Some(MateLimit::Infinite),
                        ..GoParams::default()
                    },
                )
                .await
                .expect("書ける");
            assert!(matches!(
                search.next_line().await,
                Ok(Some(SearchLine::Checkmate(MateAnswer::Answer(
                    Checkmate::NoMate
                ))))
            ));
            assert!(matches!(
                search.stop(Duration::from_secs(5)).await,
                StopAnswer::Answered(_)
            ));
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        const ANSWERS_A_CUT_LINE: &str = r#"while read line; do
  case "$line" in
    isready) echo readyok ;;
    "go mate"*) printf 'checkmate'; yes ' 7g7f' | head -c 2097152 | tr -d '\n'; printf '\n' ;;
    go*) printf 'info pv'; yes ' 7g7f' | head -c 2097152 | tr -d '\n'; printf '\ninfo depth 1 score cp 10 pv 2g2f\n' ;;
    stop) echo 'bestmove 2g2f' ;;
  esac
done"#;

        #[tokio::test]
        async fn a_cut_checkmate_line_still_answers_a_mate_search() {
            let dir = test_support::dir::temp_dir("search-cut-checkmate");
            let protocol = ready(&dir, ANSWERS_A_CUT_LINE).await;
            let mut search = protocol
                .search(
                    startpos(),
                    GoParams {
                        mate: Some(MateLimit::Infinite),
                        ..GoParams::default()
                    },
                )
                .await
                .expect("書ける");
            let line = tokio::time::timeout(Duration::from_secs(10), search.next_line())
                .await
                .expect("切った `checkmate` の行を渡していない");
            assert!(
                matches!(line, Ok(Some(SearchLine::Checkmate(_)))),
                "{:?}",
                line.map(|l| l.map(|_| ()))
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_cut_info_line_is_not_passed_on() {
            let dir = test_support::dir::temp_dir("search-cut-info");
            let protocol = ready(&dir, ANSWERS_A_CUT_LINE).await;
            let mut search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            let line = tokio::time::timeout(Duration::from_secs(10), search.next_line())
                .await
                .expect("次の行が来ない");
            assert!(
                matches!(line, Ok(Some(SearchLine::Info(ref fields))) if fields.contains(&InfoField::Pv(vec!["2g2f".to_string()]))),
                "切った行を渡している"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_stopped_search_answers() {
            let dir = test_support::dir::temp_dir("search-stop");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            let mut search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            assert!(matches!(
                search.next_line().await,
                Ok(Some(SearchLine::Info(_)))
            ));

            assert!(matches!(
                search.stop(Duration::from_secs(5)).await,
                StopAnswer::Answered(_)
            ));
            assert_eq!(
                logged(&dir),
                [
                    "isready",
                    &format!("position sfen {}", startpos()),
                    "go infinite",
                    "stop"
                ]
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_stop_without_bestmove_is_unanswered_at_the_limit() {
            let dir = test_support::dir::temp_dir("search-unanswered");
            let protocol = ready(&dir, IGNORES_STOP).await;
            let search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");

            let answer = tokio::time::timeout(
                Duration::from_secs(5),
                search.stop(Duration::from_millis(200)),
            )
            .await
            .expect("上限で返らない");
            assert!(matches!(answer, StopAnswer::Unanswered(_)), "{answer:?}");
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_late_answer_can_be_waited_for_and_holds_back_the_next_search() {
            let dir = test_support::dir::temp_dir("search-late");
            let protocol = ready(&dir, ANSWERS_STOP_LATE).await;
            let search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            let StopAnswer::Unanswered(late) = search.stop(Duration::from_millis(100)).await else {
                panic!("上限の前に答えたことになっている");
            };

            let next = tokio::time::timeout(
                Duration::from_millis(300),
                protocol.search(startpos(), infinite()),
            )
            .await;
            if let Ok(next) = next {
                panic!("遅れた答えを待つ間に次の探索を始めた: {next:?}");
            }

            tokio::time::timeout(Duration::from_secs(5), late.wait())
                .await
                .expect("遅れた答えで返らない")
                .expect("答えが来る");
            assert!(
                logged(&dir).iter().any(|l| l == "late"),
                "答えが来る前に返った: {:?}",
                logged(&dir)
            );

            let next = protocol
                .search(startpos(), infinite())
                .await
                .expect("遅れた答えの後は次の探索を始められる");
            drop(next);
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_that_exits_on_stop_is_unreachable() {
            let dir = test_support::dir::temp_dir("search-exits");
            let protocol = ready(&dir, EXITS_ON_STOP).await;
            let search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");

            let answer = search.stop(Duration::from_secs(5)).await;
            assert!(
                matches!(
                    answer,
                    StopAnswer::Unreachable(EngineError::CommunicationFailed(_))
                ),
                "{answer:?}"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn dropping_a_search_writes_stop() {
            let dir = test_support::dir::temp_dir("search-drop");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            let search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            drop(search);
            assert!(wait_logged(&dir, "stop").await, "{:?}", logged(&dir));
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_search_started_after_a_dropped_one_does_not_take_its_bestmove() {
            let dir = test_support::dir::temp_dir("search-drop-then-search");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            let first = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            drop(first);

            let mut second = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            assert!(matches!(
                second.next_line().await,
                Ok(Some(SearchLine::Info(_)))
            ));
            let next = tokio::time::timeout(Duration::from_millis(300), second.next_line()).await;
            if let Ok(line) = next {
                panic!("止めていない探索が答えを受けた: {line:?}");
            }

            let position = format!("position sfen {}", startpos());
            assert_eq!(
                logged(&dir),
                [
                    "isready",
                    position.as_str(),
                    "go infinite",
                    "stop",
                    position.as_str(),
                    "go infinite"
                ]
            );
            assert!(matches!(
                second.stop(Duration::from_secs(5)).await,
                StopAnswer::Answered(_)
            ));
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_search_dropped_while_writing_does_not_hold_the_engine() {
            let dir = test_support::dir::temp_dir("search-cancelled");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            {
                let starting = protocol.search(startpos(), infinite());
                tokio::pin!(starting);
                let polled = std::future::poll_fn(|cx| {
                    std::task::Poll::Ready(std::future::Future::poll(starting.as_mut(), cx))
                })
                .await;
                let std::task::Poll::Pending = polled else {
                    panic!("1回で返った: {polled:?}");
                };
            }
            assert!(wait_logged(&dir, "stop").await, "{:?}", logged(&dir));
            let next = tokio::time::timeout(
                Duration::from_secs(3),
                protocol.search(startpos(), infinite()),
            )
            .await;
            let Ok(Ok(next)) = next else {
                panic!("捨てた探索の後の探索が始まらない: {next:?}");
            };
            drop(next);
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_position_that_breaks_the_line_writes_nothing() {
            let dir = test_support::dir::temp_dir("search-bad-position");
            let protocol = ready(&dir, ANSWERS_STOP).await;
            let refused = protocol.search("bad\nline".to_string(), infinite()).await;
            assert!(
                matches!(refused, Err(EngineError::InvalidState(_))),
                "{refused:?}"
            );
            let search = protocol
                .search(startpos(), infinite())
                .await
                .expect("断った後も探索できる");
            search.stop(Duration::from_secs(5)).await;
            let position = format!("position sfen {}", startpos());
            assert_eq!(
                logged(&dir),
                ["isready", position.as_str(), "go infinite", "stop"]
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_search_cut_by_the_kill_says_we_stopped_it() {
            for round in 0..20 {
                let dir = test_support::dir::temp_dir("search-killed");
                let protocol = ready(&dir, ANSWERS_STOP).await;
                let mut search = protocol
                    .search(startpos(), infinite())
                    .await
                    .expect("書ける");
                assert!(matches!(
                    search.next_line().await,
                    Ok(Some(SearchLine::Info(_)))
                ));
                let (next, ()) = tokio::join!(search.next_line(), protocol.kill_engine());
                assert!(
                    matches!(&next, Err(EngineError::CommunicationFailed(detail)) if detail.to_string().contains(GONE)),
                    "{round} 回目: 落とした理由で返っていない: {next:?}"
                );
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        #[tokio::test]
        async fn only_a_ponder_search_takes_ponderhit() {
            let dir = test_support::dir::temp_dir("search-ponderhit");
            let protocol = ready(&dir, ANSWERS_STOP).await;

            let mut search = protocol
                .search(startpos(), infinite())
                .await
                .expect("書ける");
            assert!(matches!(
                search.ponderhit().await,
                Err(EngineError::InvalidState(_))
            ));
            search.stop(Duration::from_secs(5)).await;

            let mut pondering = protocol
                .search(
                    startpos(),
                    GoParams {
                        ponder: true,
                        ..infinite()
                    },
                )
                .await
                .expect("書ける");
            pondering.ponderhit().await.expect("書ける");
            assert!(wait_logged(&dir, "ponderhit").await, "{:?}", logged(&dir));
            assert!(matches!(
                pondering.ponderhit().await,
                Err(EngineError::InvalidState(_))
            ));
            pondering.stop(Duration::from_secs(5)).await;
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
