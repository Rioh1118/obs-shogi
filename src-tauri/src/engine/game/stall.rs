//! 手番のエンジンが応答しないことの判定。上限の時間と、判定に使用する条件を隠蔽する。

use std::time::{Duration, Instant};

/// `info` を返したことがあるエンジンの出力がない場合に、応答しないと判定するまでの時間
pub(super) const SEARCH_GRACE: Duration = Duration::from_secs(30);

/// 残りの持ち時間と秒読みを使用した後に、エンジンの `bestmove` を待つ上限。`enforce_engine_timeout` が偽の
/// 場合も、`info` が届いている場合も適用する
pub const HARD_TURN_LIMIT: Duration = Duration::from_secs(600);

/// 手番の対局者がエンジンかどうか
pub(super) struct IsEngine(pub(super) bool);

/// 手番のエンジンが、その対局で `info` を1回以上返したかどうか
pub(super) struct HasSpoken(pub(super) bool);

/// 手番のエンジンが応答しない場合に、理由を返す。
///
/// `budget_ms` は、手番の開始の時点の、残りの持ち時間と秒読みの合計である。`silent_for` は、最後に `info` を
/// 受信した時点か、手番の時計の開始からの経過時間である。
pub(super) fn stalled_turn(
    clock: TurnClock,
    budget_ms: u64,
    silent_for: Duration,
    thinking_is_an_engine: IsEngine,
    has_spoken: HasSpoken,
) -> Option<Stall> {
    let (thinking_is_an_engine, has_spoken) = (thinking_is_an_engine.0, has_spoken.0);
    if let TurnClock::Settling(since) = clock {
        return (since.elapsed() >= SETTLE_TIMEOUT).then_some(Stall::NotStopping);
    }

    if !thinking_is_an_engine {
        return None;
    }

    let TurnClock::Running(since) = clock else {
        return None;
    };
    let budget = Duration::from_millis(budget_ms);

    if since.elapsed() >= budget + HARD_TURN_LIMIT {
        return Some(Stall::NotAnswering);
    }

    if has_spoken && since.elapsed() >= SEARCH_GRACE && silent_for >= SEARCH_GRACE {
        return Some(Stall::NotAnswering);
    }
    None
}

/// エンジンが応答しない理由
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Stall {
    /// 停止した探索の `bestmove` が届かない
    NotStopping,
    /// 手番の探索の `bestmove` が届かない
    NotAnswering,
}

impl Stall {
    /// `GameResult::detail` に設定する説明を返す。
    pub(super) fn detail(self) -> &'static str {
        match self {
            Stall::NotStopping => "the engine did not stop searching in time",
            Stall::NotAnswering => "the engine did not answer in time",
        }
    }
}

/// 停止した探索の `bestmove` を待っている手番で、応答しないと判定するまでの時間
pub(super) const SETTLE_TIMEOUT: Duration = Duration::from_secs(10);

/// 手番の時計の状態
#[derive(Debug, Clone, Copy)]
pub(super) enum TurnClock {
    /// 動作している。値は、時計を開始した時刻である
    Running(Instant),
    /// 停止した探索の `bestmove` を待っているので、動作していない。値は、待つ処理を開始した時刻である
    Settling(Instant),
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::long_ago;
    use super::*;

    #[test]
    fn a_stalled_turn_says_which_kind_of_stall_it_is() {
        let silent = SEARCH_GRACE;
        let just_spoke = Duration::ZERO;

        assert_eq!(
            stalled_turn(
                TurnClock::Settling(Instant::now()),
                0,
                silent,
                IsEngine(true),
                HasSpoken(true)
            ),
            None
        );
        assert_eq!(
            stalled_turn(
                TurnClock::Running(Instant::now()),
                0,
                silent,
                IsEngine(true),
                HasSpoken(true)
            ),
            None
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Settling(long_ago(SETTLE_TIMEOUT)),
                600_000,
                just_spoke,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotStopping),
            "止め終わり待ちの上限は持ち時間とも便りとも無関係"
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(SEARCH_GRACE)),
                600_000,
                silent,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering),
            "黙っているのに持ち時間が残っているから待っている"
        );
        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(SEARCH_GRACE)),
                0,
                silent,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering)
        );
    }

    #[test]
    fn an_engine_that_never_prints_info_is_not_called_unresponsive() {
        let an_hour = 60 * 60 * 1000;
        let never_spoke = false;

        for elapsed in [SEARCH_GRACE, SEARCH_GRACE * 4, HARD_TURN_LIMIT] {
            assert_eq!(
                stalled_turn(
                    TurnClock::Running(long_ago(elapsed)),
                    an_hour,
                    elapsed,
                    IsEngine(true),
                    HasSpoken(never_spoke)
                ),
                None,
                "`info` を出さないエンジンを {elapsed:?} で故障扱いにしている"
            );
        }

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(
                    Duration::from_millis(an_hour) + HARD_TURN_LIMIT + Duration::from_secs(1)
                )),
                an_hour,
                Duration::ZERO,
                IsEngine(true),
                HasSpoken(never_spoke)
            ),
            Some(Stall::NotAnswering),
            "`info` を出さないエンジンに上限が1つも残っていない"
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(SEARCH_GRACE)),
                an_hour,
                SEARCH_GRACE,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering),
            "喋っていたエンジンが黙ったのに待っている"
        );
    }

    #[test]
    fn a_silent_engine_is_caught_without_waiting_out_the_clock() {
        let an_hour = 60 * 60 * 1000;

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(SEARCH_GRACE + Duration::from_secs(1))),
                an_hour,
                SEARCH_GRACE,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering),
            "黙って固まったエンジンを持ち時間ぶん待っている"
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(Duration::from_secs(1))),
                an_hour,
                Duration::from_secs(1),
                IsEngine(true),
                HasSpoken(true)
            ),
            None
        );
    }

    #[test]
    fn a_human_taking_a_long_think_is_never_called_unresponsive() {
        let half_an_hour = 30 * 60 * 1000;
        let budget = Duration::from_millis(half_an_hour);

        for elapsed in [
            budget + SEARCH_GRACE + Duration::from_secs(1),
            budget + HARD_TURN_LIMIT + Duration::from_secs(1),
            budget + HARD_TURN_LIMIT * 3,
        ] {
            assert_eq!(
                stalled_turn(
                    TurnClock::Running(long_ago(elapsed)),
                    half_an_hour,
                    elapsed,
                    IsEngine(false),
                    HasSpoken(true)
                ),
                None,
                "長考した人間を「応答しない」と呼んでいる: {elapsed:?}"
            );
        }

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(budget + HARD_TURN_LIMIT + Duration::from_secs(1))),
                half_an_hour,
                Duration::ZERO,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering)
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Settling(long_ago(SETTLE_TIMEOUT)),
                half_an_hour,
                Duration::ZERO,
                IsEngine(false),
                HasSpoken(true)
            ),
            Some(Stall::NotStopping)
        );
    }

    #[test]
    fn an_engine_that_keeps_talking_is_not_called_unresponsive() {
        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(SEARCH_GRACE * 10)),
                0,
                Duration::ZERO,
                IsEngine(true),
                HasSpoken(true)
            ),
            None,
            "読み続けているエンジンを「応答しない」と呼んでいる"
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(SEARCH_GRACE * 10)),
                0,
                SEARCH_GRACE,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering)
        );
    }

    #[test]
    fn talking_forever_still_hits_the_hard_limit() {
        let an_hour = 60 * 60 * 1000;

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(HARD_TURN_LIMIT)),
                0,
                Duration::ZERO,
                IsEngine(true),
                HasSpoken(true)
            ),
            Some(Stall::NotAnswering),
            "喋り続けるエンジンに上限が残っていない"
        );

        assert_eq!(
            stalled_turn(
                TurnClock::Running(long_ago(HARD_TURN_LIMIT)),
                an_hour,
                Duration::ZERO,
                IsEngine(true),
                HasSpoken(true)
            ),
            None,
            "持ち時間が残っているエンジンを上限で落としている"
        );
    }
}
