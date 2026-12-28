//! 持ち時間、秒読み、加算の計算と、手番のエンジンが応答しないことの判定。時計が0になる時刻と、判定に使用する
//! 上限を隠蔽する。時刻は取得しないで、呼び出し側から受け取る。

use std::time::{Duration, Instant};

use oxshogi_usi::GoParams;

use super::types::{ClockView, ClocksView, RunningClock, Side, TimeLimit};

/// 残りの持ち時間と秒読みを使用した後に、エンジンの `bestmove` を待つ上限。`enforce_engine_timeout` が偽の
/// 場合も、`info` が届いている場合も適用する
pub const HARD_TURN_LIMIT: Duration = Duration::from_secs(600);

/// `info` を返したことがあるエンジンの出力がない場合に、応答しないと判定するまでの時間
pub const SILENCE_LIMIT: Duration = Duration::from_secs(30);

/// 停止した探索の `bestmove` を待っている手番で、応答しないと判定するまでの時間
pub const SETTLE_LIMIT: Duration = Duration::from_secs(10);

/// 1つの対局者の時計
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct SideClock {
    limit: TimeLimit,
    remaining_ms: u64,
}

impl SideClock {
    /// 残りの持ち時間には、最初の指し手の加算を含める。
    fn new(limit: TimeLimit) -> Self {
        Self {
            limit,
            remaining_ms: limit.main_ms.saturating_add(limit.increment_ms),
        }
    }

    fn budget_ms(&self) -> u64 {
        self.remaining_ms.saturating_add(self.limit.byoyomi_ms)
    }

    fn view(&self) -> ClockView {
        ClockView {
            main_ms: self.remaining_ms,
            byoyomi_ms: self.limit.byoyomi_ms,
        }
    }
}

/// 2つの対局者の時計
#[derive(Debug, Clone, Copy)]
pub struct Clocks([SideClock; 2]);

impl Clocks {
    pub fn new(black: TimeLimit, white: TimeLimit) -> Self {
        Self([SideClock::new(black), SideClock::new(white)])
    }

    /// `side` の残りの持ち時間と秒読みの合計を返す。実行中の手番の経過時間は減らしていない。
    pub fn budget_ms(&self, side: Side) -> u64 {
        self.0[side.index()].budget_ms()
    }

    /// 手番の経過時間が、残りの持ち時間と秒読みの合計を超えたかどうかを返す。
    pub fn has_expired(&self, side: Side, elapsed_ms: u64) -> bool {
        elapsed_ms > self.budget_ms(side)
    }

    /// 指し手を決定しないで終局した手番の経過時間を減らす。加算は追加しない。
    pub fn charge(&mut self, side: Side, elapsed_ms: u64) {
        let clock = &mut self.0[side.index()];
        clock.remaining_ms = clock.remaining_ms.saturating_sub(elapsed_ms);
    }

    /// 決定した指し手の経過時間を減らして、加算を追加する。時間切れの場合は、持ち時間を0にして、加算を追加しない。
    pub fn consume(&mut self, side: Side, elapsed_ms: u64) {
        let has_expired = self.has_expired(side, elapsed_ms);
        self.charge(side, elapsed_ms);
        let clock = &mut self.0[side.index()];
        if !has_expired {
            clock.remaining_ms = clock.remaining_ms.saturating_add(clock.limit.increment_ms);
        }
    }

    /// フロントエンドに渡す時計の状態を返す。`running` は、時計が動作している側と、手番の経過時間（ミリ秒）である。
    /// `now_epoch_ms` は、UNIX エポックからのミリ秒である。
    pub fn view(&self, running: Option<(Side, u64)>, now_epoch_ms: u64) -> ClocksView {
        let running = running.map(|(side, elapsed_ms)| {
            let clock = &self.0[side.index()];
            // 0になった後も、時計を取得するたびに時刻が変わらないように、過去の時刻を返す。
            let main_zero_at = now_epoch_ms
                .saturating_add(clock.remaining_ms.saturating_sub(elapsed_ms))
                .saturating_sub(elapsed_ms.saturating_sub(clock.remaining_ms));
            RunningClock {
                side,
                main_zero_at,
                byoyomi_zero_at: main_zero_at.saturating_add(clock.limit.byoyomi_ms),
            }
        });
        let [black, white] = &self.0;
        ClocksView {
            black: black.view(),
            white: white.view(),
            running,
        }
    }

    /// `side` の探索の `go` に指定する時間を返す。USI の `byoyomi` は1つだけなので、`side` の秒読みを指定する。
    pub fn go(&self, side: Side) -> GoParams {
        let [black, white] = &self.0;
        let positive = |ms: u64| (ms > 0).then(|| Duration::from_millis(ms));
        GoParams {
            btime: Some(Duration::from_millis(black.remaining_ms)),
            wtime: Some(Duration::from_millis(white.remaining_ms)),
            byoyomi: positive(self.0[side.index()].limit.byoyomi_ms),
            binc: positive(black.limit.increment_ms),
            winc: positive(white.limit.increment_ms),
            ..GoParams::default()
        }
    }
}

/// 手番の時計の状態
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnClock {
    Running {
        since: Instant,
        /// 最後に `info` を受信した時刻。受信していない場合は `since` と等しい
        last_info: Instant,
    },
    /// 停止した探索の `bestmove` を待っているので、動作していない
    Settling { since: Instant },
}

impl TurnClock {
    pub fn running(now: Instant) -> Self {
        Self::Running {
            since: now,
            last_info: now,
        }
    }

    /// 手番の経過時間（ミリ秒）を返す。動作していない場合は `None` を返す。
    pub fn elapsed_ms(&self, now: Instant) -> Option<u64> {
        match self {
            Self::Running { since, .. } => {
                let elapsed = now.saturating_duration_since(*since).as_millis();
                Some(u64::try_from(elapsed).unwrap_or(u64::MAX))
            }
            Self::Settling { .. } => None,
        }
    }
}

/// 手番の対局者
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Thinker {
    Human,
    Engine {
        /// その対局で `info` を1回以上返したかどうか
        has_sent_info: bool,
    },
}

/// エンジンが応答しない理由
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stall {
    /// 停止した探索の `bestmove` が届かない
    NotStopping,
    /// 手番の探索の `bestmove` が届かない
    NotAnswering,
}

impl Stall {
    /// `GameResult::detail` に設定する説明を返す。
    pub fn detail(self) -> &'static str {
        match self {
            Self::NotStopping => "the engine did not stop searching in time",
            Self::NotAnswering => "the engine did not answer in time",
        }
    }
}

/// 手番のエンジンが応答しない場合に、理由を返す。`budget_ms` は、手番の開始の時点の `Clocks::budget_ms` である。
///
/// `info` を1回も返していないエンジンは、出力がないことだけでは判定しない。`info` を出力しないエンジンがあるため
/// である。
pub fn stall(turn: TurnClock, budget_ms: u64, thinker: Thinker, now: Instant) -> Option<Stall> {
    let passed = |since: Instant| now.saturating_duration_since(since);
    let (since, last_info) = match turn {
        TurnClock::Settling { since } => {
            return (passed(since) >= SETTLE_LIMIT).then_some(Stall::NotStopping);
        }
        TurnClock::Running { since, last_info } => (since, last_info),
    };
    let Thinker::Engine { has_sent_info } = thinker else {
        return None;
    };
    let is_over_limit = passed(since) >= Duration::from_millis(budget_ms) + HARD_TURN_LIMIT;
    let is_silent = has_sent_info && passed(last_info) >= SILENCE_LIMIT;
    (is_over_limit || is_silent).then_some(Stall::NotAnswering)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::game::types::sample::time;

    const NOW: u64 = 1_700_000_000_000;

    fn clocks(limit: TimeLimit) -> Clocks {
        Clocks::new(limit, time(1, 0, 0))
    }

    /// 先手が `elapsed_ms` で指した後の、時間切れであるかどうかと、残りの持ち時間を返す。
    fn play(clocks: &mut Clocks, elapsed_ms: u64) -> (bool, u64) {
        let has_expired = clocks.has_expired(Side::Black, elapsed_ms);
        clocks.consume(Side::Black, elapsed_ms);
        (has_expired, clocks.view(None, NOW).black.main_ms)
    }

    #[test]
    fn the_main_time_is_used_before_the_byoyomi() {
        let mut clocks = clocks(time(10_000, 30_000, 0));
        assert_eq!(play(&mut clocks, 4_000), (false, 6_000));
        for elapsed in [20_000, 29_000, 29_000] {
            assert_eq!(play(&mut clocks, elapsed), (false, 0));
        }
    }

    #[test]
    fn the_byoyomi_is_the_same_every_turn_and_is_not_carried_over() {
        let mut clocks = clocks(time(0, 30_000, 0));
        for elapsed in [30_000, 30_000, 1_000] {
            assert_eq!(play(&mut clocks, elapsed), (false, 0));
        }
        assert_eq!(play(&mut clocks, 30_001), (true, 0));
    }

    #[test]
    fn without_byoyomi_the_time_ends_after_the_last_millisecond() {
        let mut clocks = clocks(time(5_000, 0, 0));
        assert_eq!(play(&mut clocks, 5_000), (false, 0));
        assert_eq!(play(&mut clocks, 1), (true, 0));
    }

    #[test]
    fn the_increment_is_given_first_and_after_each_move() {
        let mut only_increment = clocks(time(0, 0, 10_000));
        assert!(!only_increment.has_expired(Side::Black, 100));
        assert!(only_increment.has_expired(Side::Black, 10_001));
        assert_eq!(play(&mut only_increment, 10_001), (true, 0));

        let mut clocks = clocks(time(10_000, 0, 3_000));
        assert_eq!(clocks.view(None, NOW).black.main_ms, 13_000);
        assert_eq!(play(&mut clocks, 4_000), (false, 12_000));
        assert!(!clocks.has_expired(Side::Black, 12_000));
        assert!(clocks.has_expired(Side::Black, 12_001));
    }

    #[test]
    fn a_turn_without_a_move_gets_no_increment() {
        let mut clocks = clocks(time(10_000, 0, 3_000));
        clocks.charge(Side::Black, 4_000);
        assert_eq!(clocks.view(None, NOW).black.main_ms, 9_000);
        clocks.charge(Side::Black, 90_000);
        assert_eq!(clocks.view(None, NOW).black.main_ms, 0);
        assert_eq!(clocks.view(None, NOW).white.main_ms, 1);
    }

    #[test]
    fn a_running_clock_is_the_times_when_it_reaches_zero() {
        let clocks = clocks(time(10_000, 30_000, 0));
        // 時計を取得する時刻が進んでも、0になる時刻は変わらない。
        let turn_start = NOW;
        for elapsed in [0, 4_000, 10_000, 12_000, 15_000, 60_000] {
            let view = clocks.view(Some((Side::Black, elapsed)), turn_start + elapsed);
            let running = view.running.expect("動作していない");
            assert_eq!(running.side, Side::Black);
            assert_eq!(running.main_zero_at, turn_start + 10_000);
            assert_eq!(running.byoyomi_zero_at, turn_start + 40_000);
            assert_eq!(
                (view.black.main_ms, view.black.byoyomi_ms),
                (10_000, 30_000)
            );
        }
        assert_eq!(clocks.view(None, NOW).running, None);
    }

    #[test]
    fn go_has_both_clocks_and_the_byoyomi_of_the_mover() {
        let ms = Duration::from_millis;
        let clocks = Clocks::new(time(60_000, 10_000, 0), time(50_000, 5_000, 0));
        for (side, byoyomi) in [(Side::Black, 10_000), (Side::White, 5_000)] {
            let expected = GoParams {
                btime: Some(ms(60_000)),
                wtime: Some(ms(50_000)),
                byoyomi: Some(ms(byoyomi)),
                ..GoParams::default()
            };
            assert_eq!(clocks.go(side), expected);
        }
        let clocks = Clocks::new(time(40_000, 0, 10_000), time(50_000, 0, 10_000));
        let expected = GoParams {
            btime: Some(ms(50_000)),
            wtime: Some(ms(60_000)),
            binc: Some(ms(10_000)),
            winc: Some(ms(10_000)),
            ..GoParams::default()
        };
        assert_eq!(clocks.go(Side::Black), expected);
    }

    #[test]
    fn a_stall_depends_on_what_the_engine_has_sent() {
        const HOUR: u64 = 3_600_000;
        let quiet = Thinker::Engine {
            has_sent_info: false,
        };
        let spoke = Thinker::Engine {
            has_sent_info: true,
        };
        let not_answering = Some(Stall::NotAnswering);
        // (対局者, 残りの時間, 手番の経過秒数, 最後の `info` からの秒数, 結果)
        let cases = [
            (spoke, HOUR, 30, 30, not_answering),
            (spoke, 0, 30, 30, not_answering),
            (spoke, HOUR, 29, 29, None),
            (spoke, 0, 300, 1, None),
            (quiet, HOUR, 600, 600, None),
            (quiet, 0, 599, 599, None),
            (quiet, 0, 600, 600, not_answering),
            (spoke, 0, 600, 0, not_answering),
            (quiet, HOUR, 4_199, 4_199, None),
            (quiet, HOUR, 4_200, 4_200, not_answering),
            (Thinker::Human, 0, 1_800, 1_800, None),
        ];
        let since = Instant::now();
        let after = |seconds| since + Duration::from_secs(seconds);
        for (thinker, budget_ms, elapsed, silent, expected) in cases {
            let turn = TurnClock::Running {
                since,
                last_info: after(elapsed - silent),
            };
            let found = stall(turn, budget_ms, thinker, after(elapsed));
            assert_eq!(
                found, expected,
                "{thinker:?} {budget_ms} {elapsed} {silent}"
            );
        }
        for thinker in [quiet, spoke, Thinker::Human] {
            let turn = TurnClock::Settling { since };
            assert_eq!(turn.elapsed_ms(after(10)), None);
            assert_eq!(stall(turn, HOUR, thinker, after(9)), None);
            assert_eq!(
                stall(turn, HOUR, thinker, after(10)),
                Some(Stall::NotStopping)
            );
        }
    }

    #[test]
    fn a_reason_of_a_stall_keeps_its_text() {
        let texts = [Stall::NotStopping, Stall::NotAnswering].map(Stall::detail);
        let expected = [
            "the engine did not stop searching in time",
            "the engine did not answer in time",
        ];
        assert_eq!(texts, expected);
    }
}
