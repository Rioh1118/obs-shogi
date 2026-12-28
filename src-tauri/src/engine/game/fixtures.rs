//! 対局のテストで使用する設定と時刻。エンジンのプロセスを使用しない対局の、設定の内容を隠蔽する。

use std::time::{Duration, Instant};

use super::types::*;

pub(super) use crate::engine::protocol::machine::HIRATE;

pub(super) fn minutes(n: u64) -> TimeLimit {
    TimeLimit {
        main_ms: n * 60_000,
        byoyomi_ms: 0,
        increment_ms: 0,
    }
}

pub(super) fn two_humans(initial_moves: Vec<&str>) -> GameSettings {
    GameSettings {
        black: PlayerSpec::Human {
            name: "先手".to_string(),
        },
        white: PlayerSpec::Human {
            name: "後手".to_string(),
        },
        black_time: minutes(10),
        white_time: minutes(10),
        start_sfen: HIRATE.to_string(),
        initial_moves: initial_moves.into_iter().map(String::from).collect(),
        enforce_engine_timeout: false,
    }
}

pub(super) fn long_ago(d: Duration) -> Instant {
    Instant::now()
        .checked_sub(d)
        .expect("起動直後で `Instant` を遡れない")
}
