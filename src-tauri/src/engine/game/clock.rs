//! 持ち時間、秒読み、加算の計算。時計が0になる時刻と、時間切れの判定の方法を隠蔽する。時刻は取得しないで、
//! 呼び出し側が経過時間を渡す。

use oxshogi_usi::GoParams;
use std::time::Duration;

use super::types::{ClockView, ClocksView, RunningClock, Side, TimeLimit};

/// 1つの対局者の時計
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SideClock {
    limit: TimeLimit,
    remaining_ms: u64,
}

/// `SideClock::consume` の結果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClockOutcome {
    Ok,
    /// 時間切れ
    Expired,
}

impl SideClock {
    /// `limit` の時計を作成する。残りの持ち時間には、最初の指し手の加算を含める。
    pub fn new(limit: TimeLimit) -> Self {
        Self {
            limit,
            remaining_ms: limit.main_ms.saturating_add(limit.increment_ms),
        }
    }

    fn budget_ms(&self) -> u64 {
        self.remaining_ms.saturating_add(self.limit.byoyomi_ms)
    }

    pub fn view(&self) -> ClockView {
        ClockView {
            main_ms: self.remaining_ms,
            byoyomi_ms: self.limit.byoyomi_ms,
        }
    }

    /// 手番の経過時間が、残りの持ち時間と秒読みの合計を超えたかどうかを返す。時計は変更しない。
    pub fn has_expired(&self, elapsed_ms: u64) -> bool {
        elapsed_ms > self.budget_ms()
    }

    /// 指し手を決定しないで終局した手番の経過時間を減らす。加算は追加しない。
    pub fn charge(&mut self, elapsed_ms: u64) {
        self.remaining_ms = self.remaining_ms.saturating_sub(elapsed_ms);
    }

    /// 決定した指し手の経過時間を減らして、加算を追加する。時間切れの場合は、持ち時間を0にして、加算は追加しない。
    pub fn consume(&mut self, elapsed_ms: u64) -> ClockOutcome {
        if self.has_expired(elapsed_ms) {
            self.remaining_ms = 0;
            return ClockOutcome::Expired;
        }

        let from_main = elapsed_ms.min(self.remaining_ms);
        self.remaining_ms -= from_main;

        self.remaining_ms = self.remaining_ms.saturating_add(self.limit.increment_ms);

        ClockOutcome::Ok
    }
}

/// 2つの対局者の時計
#[derive(Debug, Clone, Copy)]
pub struct GameClocks {
    clocks: [SideClock; 2],
}

impl GameClocks {
    pub fn new(black: TimeLimit, white: TimeLimit) -> Self {
        Self {
            clocks: [SideClock::new(black), SideClock::new(white)],
        }
    }

    pub fn get(&self, side: Side) -> &SideClock {
        &self.clocks[side.index()]
    }

    pub fn get_mut(&mut self, side: Side) -> &mut SideClock {
        &mut self.clocks[side.index()]
    }

    /// フロントエンドに渡す時計の状態を返す。`running` は、時計が動作している側と、手番の経過時間（ミリ秒）である。
    /// `now_epoch_ms` は、UNIX エポックからのミリ秒である。
    pub fn view(&self, running: Option<(Side, u64)>, now_epoch_ms: u64) -> ClocksView {
        let running = running.map(|(side, elapsed_ms)| {
            let clock = &self.clocks[side.index()];

            let main_left = clock.remaining_ms.saturating_sub(elapsed_ms);
            let into_byoyomi = elapsed_ms.saturating_sub(clock.remaining_ms);

            let main_zero_at = now_epoch_ms
                .saturating_add(main_left)
                .saturating_sub(into_byoyomi);

            RunningClock {
                side,
                main_zero_at,
                byoyomi_zero_at: main_zero_at.saturating_add(clock.limit.byoyomi_ms),
            }
        });

        ClocksView {
            black: self.clocks[Side::Black.index()].view(),
            white: self.clocks[Side::White.index()].view(),
            running,
        }
    }

    /// `side` の残りの持ち時間と秒読みの合計を返す。実行中の手番の経過時間は減らしていない。
    pub fn budget_ms(&self, side: Side) -> u64 {
        self.clocks[side.index()].budget_ms()
    }

    /// `side` の探索の `go` に指定する時間を返す。USI の `byoyomi` は1つだけなので、`side` の秒読みを指定する。
    pub fn think_params(&self, side: Side) -> GoParams {
        let black = &self.clocks[Side::Black.index()];
        let white = &self.clocks[Side::White.index()];
        let positive = |ms: u64| (ms > 0).then(|| Duration::from_millis(ms));

        GoParams {
            btime: Some(Duration::from_millis(black.remaining_ms)),
            wtime: Some(Duration::from_millis(white.remaining_ms)),
            byoyomi: positive(self.clocks[side.index()].limit.byoyomi_ms),
            binc: positive(black.limit.increment_ms),
            winc: positive(white.limit.increment_ms),
            ..GoParams::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sudden_death(main_ms: u64) -> TimeLimit {
        TimeLimit {
            main_ms,
            byoyomi_ms: 0,
            increment_ms: 0,
        }
    }

    fn byoyomi(main_ms: u64, byoyomi_ms: u64) -> TimeLimit {
        TimeLimit {
            main_ms,
            byoyomi_ms,
            increment_ms: 0,
        }
    }

    fn minutes_ms(n: u64) -> TimeLimit {
        sudden_death(n * 60_000)
    }

    fn fischer(main_ms: u64, increment_ms: u64) -> TimeLimit {
        TimeLimit {
            main_ms,
            byoyomi_ms: 0,
            increment_ms,
        }
    }

    #[test]
    fn validate_accepts_every_shape_we_want_to_support() {
        let allowed = [
            ("切れ負け", sudden_death(600_000)),
            ("秒読みのみ", byoyomi(0, 30_000)),
            ("持ち時間＋秒読み", byoyomi(600_000, 30_000)),
            ("フィッシャー", fischer(300_000, 5_000)),
            ("持ち時間0のフィッシャー", fischer(0, 10_000)),
        ];
        for (label, limit) in allowed {
            assert!(limit.validate().is_ok(), "{label} が弾かれた: {limit:?}");
        }
    }

    #[test]
    fn validate_rejects_times_beyond_the_cap() {
        let huge = TimeLimit {
            main_ms: u64::MAX,
            byoyomi_ms: 0,
            increment_ms: 1,
        };
        assert!(huge.validate().is_err(), "溢れる持ち時間を通している");

        let at_limit = sudden_death(24 * 60 * 60 * 1000);
        assert!(at_limit.validate().is_ok());
        let over = sudden_death(24 * 60 * 60 * 1000 + 1);
        assert!(over.validate().is_err());
    }

    #[test]
    fn validate_rejects_byoyomi_with_increment_and_all_zero() {
        let both = TimeLimit {
            main_ms: 600_000,
            byoyomi_ms: 30_000,
            increment_ms: 5_000,
        };
        assert!(both.validate().is_err());

        let nothing = TimeLimit {
            main_ms: 0,
            byoyomi_ms: 0,
            increment_ms: 0,
        };
        assert!(nothing.validate().is_err());
    }

    #[test]
    fn main_time_is_spent_before_byoyomi() {
        let mut clock = SideClock::new(byoyomi(10_000, 30_000));

        assert_eq!(clock.consume(4_000), ClockOutcome::Ok);
        assert_eq!(clock.remaining_ms, 6_000);

        assert_eq!(clock.consume(20_000), ClockOutcome::Ok);
        assert_eq!(clock.remaining_ms, 0);

        assert_eq!(clock.consume(29_000), ClockOutcome::Ok);
        assert_eq!(clock.consume(29_000), ClockOutcome::Ok);
    }

    #[test]
    fn byoyomi_is_given_again_every_move_but_not_carried_over() {
        let mut clock = SideClock::new(byoyomi(0, 30_000));

        assert_eq!(clock.consume(30_000), ClockOutcome::Ok);
        assert_eq!(clock.consume(30_000), ClockOutcome::Ok);
        assert_eq!(clock.consume(1_000), ClockOutcome::Ok);
        assert_eq!(clock.remaining_ms, 0);
        assert_eq!(clock.consume(30_001), ClockOutcome::Expired);
    }

    #[test]
    fn sudden_death_expires_when_main_time_runs_out() {
        let mut clock = SideClock::new(sudden_death(5_000));
        assert_eq!(clock.consume(5_000), ClockOutcome::Ok);
        assert_eq!(clock.remaining_ms, 0);
        assert_eq!(clock.consume(1), ClockOutcome::Expired);
    }

    #[test]
    fn a_fischer_game_without_main_time_can_play_its_first_move() {
        let clock = SideClock::new(fischer(0, 10_000));
        assert_eq!(clock.remaining_ms, 10_000);
        assert!(!clock.has_expired(100), "開始直後に時間切れになっている");
        assert!(clock.has_expired(10_001));
    }

    #[test]
    fn increment_is_added_only_after_a_move_lands() {
        let mut clock = SideClock::new(fischer(10_000, 3_000));
        assert_eq!(clock.remaining_ms, 13_000);

        assert_eq!(clock.consume(4_000), ClockOutcome::Ok);
        assert_eq!(clock.remaining_ms, 12_000);

        assert_eq!(clock.consume(12_001), ClockOutcome::Expired);
    }

    #[test]
    fn charging_a_move_that_never_landed_does_not_pay_the_increment() {
        let mut clock = SideClock::new(fischer(10_000, 3_000));
        assert_eq!(clock.remaining_ms, 13_000);

        clock.charge(4_000);
        assert_eq!(clock.remaining_ms, 9_000, "加算が足されている");
    }

    #[test]
    fn charging_more_than_what_is_left_settles_at_zero() {
        let mut clock = SideClock::new(minutes_ms(1));
        clock.charge(90_000);
        assert_eq!(clock.remaining_ms, 0);
    }

    #[test]
    fn a_running_clock_is_published_as_deadlines() {
        let clocks = GameClocks::new(byoyomi(10_000, 30_000), minutes_ms(10));
        const NOW: u64 = 1_700_000_000_000;

        let during_main = clocks
            .view(Some((Side::Black, 4_000)), NOW)
            .running
            .unwrap();
        assert_eq!(during_main.main_zero_at, NOW + 6_000);
        assert_eq!(during_main.byoyomi_zero_at, NOW + 6_000 + 30_000);

        let into_byoyomi = clocks
            .view(Some((Side::Black, 15_000)), NOW)
            .running
            .unwrap();
        assert_eq!(into_byoyomi.main_zero_at, NOW - 5_000);
        assert_eq!(into_byoyomi.byoyomi_zero_at, NOW + 25_000);
    }

    #[test]
    fn a_deadline_that_has_just_run_out_points_at_now() {
        let clocks = GameClocks::new(byoyomi(10_000, 30_000), minutes_ms(10));
        const NOW: u64 = 1_700_000_000_000;

        let running = clocks
            .view(Some((Side::Black, 10_000)), NOW)
            .running
            .unwrap();
        assert_eq!(running.main_zero_at, NOW);
        assert_eq!(
            running.byoyomi_zero_at,
            NOW + 30_000,
            "秒読みが満額で出ていない"
        );
    }

    #[test]
    fn an_exhausted_deadline_does_not_advance_when_the_view_is_rebuilt() {
        let clocks = GameClocks::new(byoyomi(10_000, 30_000), minutes_ms(10));
        const NOW: u64 = 1_700_000_000_000;
        let expected = NOW - 2_000;

        for (elapsed_ms, at) in [(12_000, NOW), (12_500, NOW + 500), (15_000, NOW + 3_000)] {
            let running = clocks.view(Some((Side::Black, elapsed_ms)), at).running;
            let running = running.expect("手番側の時計が出ていない");
            assert_eq!(
                running.main_zero_at, expected,
                "{elapsed_ms}ms 時点で持ち時間の期限が動いた"
            );
            assert_eq!(
                running.byoyomi_zero_at,
                expected + 30_000,
                "{elapsed_ms}ms 時点で秒読みの期限が動いた"
            );
        }
    }

    #[test]
    fn a_deadline_past_the_byoyomi_does_not_advance_either() {
        let clocks = GameClocks::new(byoyomi(10_000, 30_000), minutes_ms(10));
        const NOW: u64 = 1_700_000_000_000;

        let first = clocks
            .view(Some((Side::Black, 60_000)), NOW)
            .running
            .unwrap();
        let later = clocks
            .view(Some((Side::Black, 60_500)), NOW + 500)
            .running
            .unwrap();

        assert_eq!(first.main_zero_at, NOW - 50_000);
        assert_eq!(first.byoyomi_zero_at, NOW - 20_000);
        assert_eq!(later.main_zero_at, first.main_zero_at);
        assert_eq!(later.byoyomi_zero_at, first.byoyomi_zero_at);
    }

    #[test]
    fn a_stopped_clock_carries_no_deadline() {
        let clocks = GameClocks::new(byoyomi(10_000, 30_000), minutes_ms(10));

        let view = clocks.view(None, 1_700_000_000_000);
        assert!(view.running.is_none());
        assert_eq!(view.black.main_ms, 10_000);
        assert_eq!(view.black.byoyomi_ms, 30_000);
    }

    #[test]
    fn go_carries_both_clocks_and_the_mover_byoyomi() {
        let clocks = GameClocks::new(byoyomi(60_000, 10_000), byoyomi(50_000, 5_000));

        assert_eq!(
            oxshogi_usi::GuiCommand::Go(clocks.think_params(Side::Black)).to_string(),
            "go btime 60000 wtime 50000 byoyomi 10000"
        );
        assert_eq!(
            oxshogi_usi::GuiCommand::Go(clocks.think_params(Side::White)).to_string(),
            "go btime 60000 wtime 50000 byoyomi 5000"
        );
    }

    #[test]
    fn go_carries_increments_for_both_sides() {
        let clocks = GameClocks::new(fischer(40_000, 10_000), fischer(50_000, 10_000));
        assert_eq!(
            oxshogi_usi::GuiCommand::Go(clocks.think_params(Side::Black)).to_string(),
            "go btime 50000 wtime 60000 binc 10000 winc 10000"
        );
    }
}
