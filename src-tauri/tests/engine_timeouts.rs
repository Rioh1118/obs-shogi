use app_lib::{
    CLOSE_ABORT_TIMEOUT, CLOSE_IDLE_TIMEOUT, CLOSE_TIMEOUT, HARD_TURN_LIMIT, KILL_TIMEOUT,
    READY_TIMEOUT, SPAWN_TIMEOUT, START_TIMEOUT, SWEEP_TIMEOUT, USI_OK_TIMEOUT, WRITE_TIMEOUT,
};

#[test]
fn closing_never_waits_as_long_as_a_stuck_engine() {
    assert!(
        CLOSE_TIMEOUT < HARD_TURN_LIMIT,
        "終了時の予算({CLOSE_TIMEOUT:?})が、固まったエンジンへの猶予({HARD_TURN_LIMIT:?})以上。\
         アプリを閉じるのに対局の監視（watchdog）と同じだけ待つことになる"
    );
}

#[test]
fn the_close_budget_is_deliberately_short() {
    assert!(
        CLOSE_TIMEOUT < CLOSE_ABORT_TIMEOUT + CLOSE_IDLE_TIMEOUT,
        "CLOSE_TIMEOUT({CLOSE_TIMEOUT:?}) が1局を閉じ切る値以上。\
         合わせに行くなら、終了が何秒待たされるかを測ってから決めること"
    );
    assert!(
        CLOSE_TIMEOUT > WRITE_TIMEOUT,
        "CLOSE_TIMEOUT({CLOSE_TIMEOUT:?}) が1件の書き込みの上限({WRITE_TIMEOUT:?})以下。\
         `gameover` も `quit` も1行も書けないまま切り上げることになる"
    );
}

#[test]
fn the_sweep_can_finish_at_least_one_kill() {
    assert!(
        SWEEP_TIMEOUT > KILL_TIMEOUT,
        "SWEEP_TIMEOUT({SWEEP_TIMEOUT:?}) が1本を落とす上限({KILL_TIMEOUT:?})以下。\
         1本も落とし切れないまま予算が尽きる"
    );
}

#[test]
fn starting_a_game_is_bounded_below_the_slowest_step() {
    assert!(
        START_TIMEOUT < READY_TIMEOUT,
        "START_TIMEOUT({START_TIMEOUT:?}) が `readyok` を待つ上限({READY_TIMEOUT:?})以上。\
         全体の締切が段階ごとの上限に飲まれている"
    );
    assert!(
        START_TIMEOUT > USI_OK_TIMEOUT,
        "START_TIMEOUT({START_TIMEOUT:?}) が `usiok` を待つ上限({USI_OK_TIMEOUT:?})以下。\
         最初の段階を待ち切る前に全体が切れる"
    );
}

#[test]
fn the_steps_alone_would_overrun_the_start_budget() {
    let one_engine = SPAWN_TIMEOUT + USI_OK_TIMEOUT + READY_TIMEOUT;

    assert!(
        one_engine > START_TIMEOUT,
        "1体ぶんの段階の上限の和({one_engine:?})が全体の締切({START_TIMEOUT:?})以下。\
         締切が何も縮めていない"
    );
}
