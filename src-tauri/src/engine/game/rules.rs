//! 1つの対局の判定。操作、探索の結果、時間の経過が届く順序の違いを隠蔽する。入出力を実行しないで、呼び出し側が
//! 実行する処理（`Effect`）を返す。時刻は引数で受け取る。

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use oxshogi_usi::GoParams;

use crate::engine::logging::shown;
use crate::engine::wire::AnalysisResult;

use super::clock::{stall, Clocks, Stall, Thinker, TurnClock};
use super::types::{
    validate_usi_move, ClocksView, GameEvent, GameId, GameOverReason, GamePhaseView, GameResult,
    GameSettings, GameSnapshot, Side, MAX_PLIES, SIDES,
};

/// `ClockUpdated` を発行する間隔の下限
const CLOCK_INTERVAL: Duration = Duration::from_millis(500);

/// `MoveDecided` から裁定までを待つ上限
const RULING_LIMIT: Duration = Duration::from_secs(30);

/// `GameResult::detail` の文字数の上限
pub const MAX_DETAIL_LEN: usize = 512;

/// 終局した対局の操作を拒否する説明
pub const ALREADY_OVER: &str = "game is already over";

/// 現在の時刻
#[derive(Debug, Clone, Copy)]
pub struct Now {
    pub at: Instant,
    /// UNIX エポックからのミリ秒。`None` は、取得できないことを示す
    pub epoch_ms: Option<u64>,
}

/// 対局の操作
#[derive(Debug, Clone)]
pub enum Action {
    /// 人の対局者の指し手を決定する。合法手であるかどうかは検査しない。
    ///
    /// 成功した場合は `GameEvent::MoveDecided` を発行して、`Continue` か `EndByRule` を待つ。手番ではない場合、
    /// エンジンの対局者の場合、指し手の形式が正しくない場合、裁定を待っている場合、時間切れになった場合は拒否する。
    SubmitMove { side: Side, usi_move: String },
    /// 対局を続行する裁定を返して、次の手番を開始する。`moves` は、棋譜の開始局面からの全部の指し手で、最後は
    /// `GameEvent::MoveDecided` の指し手である。
    ///
    /// 指し手の数が `MAX_PLIES` を超えた場合は、終局にして、成功を返す。裁定を待っていない場合と、`moves` が
    /// 前の列に決定した指し手を1つ追加した列ではない場合は拒否する。
    Continue { moves: Vec<String> },
    /// `GameOverReason::Rule` で終局にする。`winner` の `None` は引き分けである。長い `detail` は、拒否しないで
    /// 切り詰める。
    EndByRule {
        winner: Option<Side>,
        detail: Option<String>,
    },
    /// 人の対局者の投了で終局にする。エンジンの対局者の場合は拒否する。
    Resign { side: Side },
    /// 勝敗なしで終局にする。
    Abort,
}

/// 1回の探索の結果
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SearchOutcome {
    /// `ponder` は、エンジンが予測した、相手の次の指し手である
    Move {
        usi: String,
        ponder: Option<String>,
    },
    Resign,
    /// `bestmove win`（入玉宣言）
    DeclareWin,
    /// `Effect::Stop` で停止した
    Stopped,
    /// `Effect::Stop` に応答しない。エンジンは、探索中として扱う
    StopUnanswered,
    /// 探索を開始できなかったか、途中でエンジンが終了したか、`stop` を送れなかった。値は説明である
    Failed(String),
}

/// 呼び出し側が実行する処理。`Game::next_effect` が返した順序で、1つずつ実行する
#[derive(Debug)]
pub enum Effect {
    Emit(GameEvent),
    /// 探索を開始する。結果は `Game::search_ended` で渡す。同じ対局者の前の探索は終了している
    Search {
        side: Side,
        position: String,
        go: GoParams,
    },
    /// 実行中の探索に、停止を依頼する。停止の完了を待たない
    Stop(Side),
    /// 実行中の先読みに `ponderhit` を送る。送った結果は、次の処理の前に `Game::ponderhit_sent` で渡す
    Ponderhit(Side),
    /// 探索していないエンジンに `gameover` を送る
    GameOver {
        side: Side,
        result: oxshogi_usi::GameResult,
    },
}

/// 1つの対局の状態
#[derive(Debug)]
pub struct Game {
    id: GameId,
    settings: GameSettings,
    phase: Phase,
    /// 棋譜の開始局面からの指し手。裁定を待っている指し手は含まない
    moves: Vec<String>,
    clocks: Clocks,
    engines: [EngineState; 2],
    last_clock_event: Instant,
    effects: VecDeque<Effect>,
}

#[derive(Debug)]
enum Phase {
    Thinking {
        side: Side,
        clock: TurnClock,
    },
    AwaitingRuling {
        last_mover: Side,
        usi_move: String,
        ponder_move: Option<String>,
        since: Instant,
    },
    Over(GameResult),
}

/// 1つの対局者のエンジンの状態。人の対局者では、最初の値のままになる
#[derive(Debug, Default)]
struct EngineState {
    search: Search,
    has_sent_info: bool,
}

#[derive(Debug, Default, PartialEq, Eq)]
enum Search {
    #[default]
    Idle,
    Thinking,
    /// `expected` は、相手が指すと予測した指し手である
    Pondering {
        expected: String,
    },
    /// 停止を依頼した。終局していない場合は、停止した後に手番の探索を開始する
    Stopping,
    /// 停止の依頼に応答しなかった
    Unresponsive,
}

impl Game {
    /// 検査済みの設定で対局を作成して、最初の手番を開始する。
    pub fn start(id: GameId, settings: GameSettings, now: Now) -> Self {
        let side = settings.side_after(settings.initial_moves.len());
        let mut game = Self {
            id,
            phase: Phase::Thinking {
                side,
                clock: TurnClock::running(now.at),
            },
            moves: settings.initial_moves.clone(),
            clocks: Clocks::new(settings.black_time, settings.white_time),
            settings,
            engines: Default::default(),
            last_clock_event: now.at,
            effects: VecDeque::new(),
        };
        game.emit_turn(side, now);
        game.begin_turn(side, now);
        game
    }

    /// 次に実行する処理を返す。`None` は、全部の処理を返したことを示す。
    pub fn next_effect(&mut self) -> Option<Effect> {
        self.effects.pop_front()
    }

    pub fn is_over(&self) -> bool {
        matches!(self.phase, Phase::Over(_))
    }

    pub fn snapshot(&self, now: Now) -> GameSnapshot {
        let phase = match &self.phase {
            Phase::Thinking { side, .. } => GamePhaseView::Thinking { side: *side },
            Phase::AwaitingRuling {
                last_mover,
                usi_move,
                ..
            } => GamePhaseView::AwaitingRuling {
                last_mover: *last_mover,
                usi_move: usi_move.clone(),
            },
            Phase::Over(result) => GamePhaseView::Over {
                result: result.clone(),
            },
        };
        GameSnapshot {
            game_id: self.id.clone(),
            black_name: self.settings.black.name().to_string(),
            white_name: self.settings.white.name().to_string(),
            phase,
            moves: self.moves.clone(),
            clocks: self.clocks_view(now),
        }
    }

    /// 対局の操作を実行する。
    ///
    /// # エラー
    ///
    /// 操作を拒否した理由を返す。時間切れの後の `SubmitMove` を除いて、拒否した場合は状態を変更しない。終局した
    /// 対局では、全部の操作を `ALREADY_OVER` で拒否する。
    pub fn act(&mut self, action: Action, now: Now) -> Result<(), String> {
        if self.is_over() {
            return Err(ALREADY_OVER.to_string());
        }
        match action {
            Action::SubmitMove { side, usi_move } => self.submit_move(side, usi_move, now),
            Action::Continue { moves } => self.continue_with(moves, now),
            Action::EndByRule { winner, detail } => {
                self.finish(winner, GameOverReason::Rule, detail, now);
                Ok(())
            }
            Action::Resign { side } => {
                self.require_human(side)?;
                self.finish(Some(side.opponent()), GameOverReason::Resign, None, now);
                Ok(())
            }
            Action::Abort => {
                self.finish(None, GameOverReason::Aborted, None, now);
                Ok(())
            }
        }
    }

    fn submit_move(&mut self, side: Side, usi_move: String, now: Now) -> Result<(), String> {
        let Phase::Thinking { side: to_move, .. } = self.phase else {
            return Err("a ruling is still pending; retry after continue_game".to_string());
        };
        if to_move != side {
            return Err(format!("it is not {side:?}'s turn"));
        }
        self.require_human(side)?;
        validate_usi_move(&usi_move)?;
        self.decide_move(side, usi_move, None, now);
        if self.is_over() {
            return Err("the clock ran out before the move landed".to_string());
        }
        Ok(())
    }

    fn require_human(&self, side: Side) -> Result<(), String> {
        if self.settings.player(side).is_engine() {
            return Err("this side is played by an engine".to_string());
        }
        Ok(())
    }

    fn continue_with(&mut self, moves: Vec<String>, now: Now) -> Result<(), String> {
        let Phase::AwaitingRuling {
            last_mover,
            usi_move,
            ponder_move,
            ..
        } = &self.phase
        else {
            return Err("not awaiting a ruling".to_string());
        };
        let extends = |(_, before): &(&String, &[String])| **before == *self.moves;
        let Some((last, _)) = moves.split_last().filter(extends) else {
            return Err(format!(
                "move list is not the current one plus {usi_move} (have {} moves, got {})",
                self.moves.len(),
                moves.len()
            ));
        };
        if last != usi_move {
            return Err(format!(
                "move list does not end with the move just decided ({usi_move})"
            ));
        }
        let (last_mover, last_move) = (*last_mover, usi_move.clone());
        let ponder_move = ponder_move.clone();

        if moves.len() > MAX_PLIES {
            let detail = format!("the game reached the {MAX_PLIES} ply limit");
            self.finish(None, GameOverReason::Rule, Some(detail), now);
            return Ok(());
        }
        self.moves = moves;
        let next = last_mover.opponent();
        self.phase = Phase::Thinking {
            side: next,
            clock: TurnClock::Settling { since: now.at },
        };

        let is_expected = matches!(&self.engine(next).search,
            Search::Pondering { expected } if *expected == last_move);
        if is_expected {
            self.effects.push_back(Effect::Ponderhit(next));
        } else {
            self.begin_turn_after_search(next, now);
        }
        if let Some(expected) = ponder_move {
            self.start_ponder(last_mover, expected);
        }
        if !is_expected {
            self.emit_turn(next, now);
        }
        Ok(())
    }

    /// `Effect::Ponderhit` の結果を渡す。`is_sent` が偽の場合は、先読みを停止して、探索を開始し直す。
    pub fn ponderhit_sent(&mut self, side: Side, is_sent: bool, now: Now) {
        if !self.is_to_move(side) {
            return;
        }
        if is_sent {
            self.engine_mut(side).search = Search::Thinking;
            self.start_clock(now);
        } else {
            self.begin_turn_after_search(side, now);
        }
        self.emit_turn(side, now);
    }

    /// 実行中の探索の途中経過を渡す。
    pub fn search_info(&mut self, side: Side, result: AnalysisResult, now: Now) {
        self.engine_mut(side).has_sent_info = true;
        if self.engine(side).search != Search::Thinking {
            return;
        }
        if let Phase::Thinking {
            clock: TurnClock::Running { last_info, .. },
            ..
        } = &mut self.phase
        {
            *last_info = now.at;
        }
        self.emit(GameEvent::SearchInfo {
            game_id: self.id.clone(),
            side,
            result,
        });
    }

    /// 探索の結果を渡す。`outcome` が `StopUnanswered` ではない場合は、エンジンが次の探索を開始できる。
    pub fn search_ended(&mut self, side: Side, outcome: SearchOutcome, now: Now) {
        let after = if outcome == SearchOutcome::StopUnanswered {
            Search::Unresponsive
        } else {
            Search::Idle
        };
        let is_unresponsive = after == Search::Unresponsive;
        let before = std::mem::replace(&mut self.engine_mut(side).search, after);

        if let Phase::Over(result) = &self.phase {
            if !is_unresponsive {
                let result = told(side, result.winner);
                self.effects.push_back(Effect::GameOver { side, result });
            }
            return;
        }
        let failure = match &outcome {
            SearchOutcome::StopUnanswered => Some(Stall::NotStopping.detail().to_string()),
            SearchOutcome::Failed(detail) => Some(detail.clone()),
            SearchOutcome::Move { .. }
            | SearchOutcome::Resign
            | SearchOutcome::DeclareWin
            | SearchOutcome::Stopped => None,
        };
        if let Some(detail) = failure {
            self.lose_by_failure(side, detail, now);
            return;
        }
        if !self.is_to_move(side) {
            return;
        }
        if before == Search::Stopping {
            self.begin_turn(side, now);
            return;
        }
        match outcome {
            SearchOutcome::Move { usi, ponder } => match validate_usi_move(&usi) {
                Ok(()) => {
                    let ponder = ponder.filter(|expected| validate_usi_move(expected).is_ok());
                    self.decide_move(side, usi, ponder, now);
                }
                Err(why) => {
                    let detail = format!("engine returned an unusable bestmove: {why}");
                    self.lose_by_failure(side, detail, now);
                }
            },
            SearchOutcome::Resign => {
                self.finish(Some(side.opponent()), GameOverReason::Resign, None, now);
            }
            SearchOutcome::DeclareWin => {
                self.finish(Some(side), GameOverReason::DeclareWin, None, now);
            }
            SearchOutcome::Stopped | SearchOutcome::StopUnanswered | SearchOutcome::Failed(_) => {}
        }
    }

    /// 時間の経過を判定する。1秒より十分に短い間隔で呼び出す。
    pub fn tick(&mut self, now: Now) {
        match &self.phase {
            Phase::Thinking { side, clock } => {
                let (side, clock) = (*side, *clock);
                let budget_ms = self.clocks.budget_ms(side);
                if let Some(stall) = stall(clock, budget_ms, self.thinker(side), now.at) {
                    self.lose_by_failure(side, stall.detail().to_string(), now);
                    return;
                }
                let elapsed = clock.elapsed_ms(now.at);
                if elapsed.is_some_and(|ms| self.loses_on_time(side, ms)) {
                    self.finish(Some(side.opponent()), GameOverReason::Timeout, None, now);
                    return;
                }
            }
            Phase::AwaitingRuling { since, .. } => {
                if now.at.saturating_duration_since(*since) >= RULING_LIMIT {
                    let detail = "no ruling came back from the app".to_string();
                    self.finish(None, GameOverReason::RulingTimeout, Some(detail), now);
                }
                return;
            }
            Phase::Over(_) => return,
        }
        if now.at.saturating_duration_since(self.last_clock_event) >= CLOCK_INTERVAL {
            self.last_clock_event = now.at;
            self.emit(GameEvent::ClockUpdated {
                game_id: self.id.clone(),
                clocks: self.clocks_view(now),
            });
        }
    }

    fn decide_move(
        &mut self,
        mover: Side,
        usi_move: String,
        ponder_move: Option<String>,
        now: Now,
    ) {
        let elapsed_ms = self.running_turn(now).map_or(0, |(_, ms)| ms);
        if self.loses_on_time(mover, elapsed_ms) {
            self.finish(Some(mover.opponent()), GameOverReason::Timeout, None, now);
            return;
        }
        self.clocks.consume(mover, elapsed_ms);
        self.phase = Phase::AwaitingRuling {
            last_mover: mover,
            usi_move: usi_move.clone(),
            ponder_move,
            since: now.at,
        };
        self.emit(GameEvent::MoveDecided {
            game_id: self.id.clone(),
            side: mover,
            usi_move,
            elapsed_ms,
            clocks: self.clocks_view(now),
        });
    }

    /// 実行中の探索がある場合は、停止した後に手番の探索を開始する。
    fn begin_turn_after_search(&mut self, side: Side, now: Now) {
        match self.engine(side).search {
            Search::Idle => self.begin_turn(side, now),
            Search::Thinking | Search::Pondering { .. } => self.stop(side),
            Search::Stopping => {}
            // 応答しなかった時点で終局しているので、手番にならない。
            Search::Unresponsive => {}
        }
    }

    fn begin_turn(&mut self, side: Side, now: Now) {
        self.start_clock(now);
        if self.settings.player(side).is_engine() {
            self.engine_mut(side).search = Search::Thinking;
            let position = self.position(None);
            let go = self.clocks.go(side);
            self.effects
                .push_back(Effect::Search { side, position, go });
        }
    }

    fn start_clock(&mut self, now: Now) {
        if let Phase::Thinking { clock, .. } = &mut self.phase {
            *clock = TurnClock::running(now.at);
        }
    }

    fn start_ponder(&mut self, side: Side, expected: String) {
        if !self.settings.player(side).ponders() || self.engine(side).search != Search::Idle {
            return;
        }
        let position = self.position(Some(&expected));
        let go = GoParams {
            ponder: true,
            ..self.clocks.go(side)
        };
        self.engine_mut(side).search = Search::Pondering { expected };
        self.effects
            .push_back(Effect::Search { side, position, go });
    }

    fn stop(&mut self, side: Side) {
        self.engine_mut(side).search = Search::Stopping;
        self.effects.push_back(Effect::Stop(side));
    }

    fn lose_by_failure(&mut self, side: Side, detail: String, now: Now) {
        let winner = Some(side.opponent());
        self.finish(winner, GameOverReason::EngineFailure, Some(detail), now);
    }

    fn finish(
        &mut self,
        winner: Option<Side>,
        reason: GameOverReason,
        detail: Option<String>,
        now: Now,
    ) {
        if let Some((side, elapsed_ms)) = self.running_turn(now) {
            self.clocks.charge(side, elapsed_ms);
        }
        let result = GameResult {
            winner,
            reason,
            detail: detail.map(|detail| shown(&detail, MAX_DETAIL_LEN)),
        };
        self.phase = Phase::Over(result.clone());

        let mut idle = Vec::new();
        for side in SIDES {
            match self.engine(side).search {
                Search::Thinking | Search::Pondering { .. } => self.stop(side),
                Search::Idle if self.settings.player(side).is_engine() => idle.push(side),
                Search::Idle | Search::Stopping | Search::Unresponsive => {}
            }
        }
        self.emit(GameEvent::Over {
            game_id: self.id.clone(),
            result,
            clocks: self.clocks_view(now),
        });
        // 探索しているエンジンには、`search_ended` で探索の終了を受け取った後に送る。
        for side in idle {
            let result = told(side, winner);
            self.effects.push_back(Effect::GameOver { side, result });
        }
    }

    fn position(&self, expected: Option<&String>) -> String {
        let moves: Vec<&str> = self
            .moves
            .iter()
            .chain(expected)
            .map(String::as_str)
            .collect();
        if moves.is_empty() {
            self.settings.start_sfen.clone()
        } else {
            format!("{} moves {}", self.settings.start_sfen, moves.join(" "))
        }
    }

    fn engine(&self, side: Side) -> &EngineState {
        &self.engines[side.index()]
    }

    fn engine_mut(&mut self, side: Side) -> &mut EngineState {
        &mut self.engines[side.index()]
    }

    fn thinker(&self, side: Side) -> Thinker {
        if self.settings.player(side).is_engine() {
            Thinker::Engine {
                has_sent_info: self.engine(side).has_sent_info,
            }
        } else {
            Thinker::Human
        }
    }

    fn is_to_move(&self, side: Side) -> bool {
        matches!(self.phase, Phase::Thinking { side: to_move, .. } if to_move == side)
    }

    fn loses_on_time(&self, side: Side, elapsed_ms: u64) -> bool {
        let is_enforced =
            !self.settings.player(side).is_engine() || self.settings.enforce_engine_timeout;
        is_enforced && self.clocks.has_expired(side, elapsed_ms)
    }

    fn running_turn(&self, now: Now) -> Option<(Side, u64)> {
        match &self.phase {
            Phase::Thinking { side, clock } => Some((*side, clock.elapsed_ms(now.at)?)),
            Phase::AwaitingRuling { .. } | Phase::Over(_) => None,
        }
    }

    fn clocks_view(&self, now: Now) -> ClocksView {
        match now.epoch_ms {
            Some(epoch_ms) => self.clocks.view(self.running_turn(now), epoch_ms),
            None => self.clocks.view(None, 0),
        }
    }

    fn emit_turn(&mut self, side: Side, now: Now) {
        self.emit(GameEvent::TurnChanged {
            game_id: self.id.clone(),
            side,
            clocks: self.clocks_view(now),
        });
    }

    fn emit(&mut self, event: GameEvent) {
        self.effects.push_back(Effect::Emit(event));
    }
}

fn told(side: Side, winner: Option<Side>) -> oxshogi_usi::GameResult {
    match winner {
        None => oxshogi_usi::GameResult::Draw,
        Some(winner) if winner == side => oxshogi_usi::GameResult::Win,
        Some(_) => oxshogi_usi::GameResult::Lose,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::game::types::sample::{engine, game, human, time, HIRATE};

    const EPOCH: u64 = 1_700_000_000_000;

    /// 時刻を進めながら、1つの対局に操作を渡す
    struct Bench {
        game: Game,
        start: Instant,
        elapsed: Duration,
    }

    impl Bench {
        fn new(settings: GameSettings) -> Self {
            assert_eq!(settings.validate(), Ok(()));
            let start = Instant::now();
            let now = Now {
                at: start,
                epoch_ms: Some(EPOCH),
            };
            Self {
                game: Game::start(GameId::new("g".to_string()), settings, now),
                start,
                elapsed: Duration::ZERO,
            }
        }

        fn now(&self) -> Now {
            let passed = u64::try_from(self.elapsed.as_millis()).expect("時間");
            Now {
                at: self.start + self.elapsed,
                epoch_ms: Some(EPOCH + passed),
            }
        }

        fn pass(&mut self, ms: u64) {
            self.elapsed += Duration::from_millis(ms);
        }

        fn act(&mut self, action: Action) -> Result<(), String> {
            self.game.act(action, self.now())
        }

        fn submit(&mut self, side: Side, usi_move: &str) -> Result<(), String> {
            let usi_move = usi_move.to_string();
            self.act(Action::SubmitMove { side, usi_move })
        }

        fn rule(&mut self, moves: &str) -> Result<(), String> {
            let moves = moves.split_whitespace().map(str::to_string).collect();
            self.act(Action::Continue { moves })
        }

        fn info(&mut self, side: Side) {
            let now = self.now();
            self.game.search_info(side, AnalysisResult::default(), now);
        }

        fn ended(&mut self, side: Side, outcome: SearchOutcome) {
            let now = self.now();
            self.game.search_ended(side, outcome, now);
        }

        fn best(&mut self, side: Side, usi: &str, ponder: Option<&str>) {
            let ponder = ponder.map(str::to_string);
            let usi = usi.to_string();
            self.ended(side, SearchOutcome::Move { usi, ponder });
        }

        fn ponderhit(&mut self, side: Side, is_sent: bool) {
            let now = self.now();
            self.game.ponderhit_sent(side, is_sent, now);
        }

        fn tick(&mut self) {
            let now = self.now();
            self.game.tick(now);
        }

        /// 前の呼び出しの後に返された処理を、1つずつ短い文にして返す。
        fn effects(&mut self) -> Vec<String> {
            std::iter::from_fn(|| self.game.next_effect())
                .map(|effect| text(&effect))
                .collect()
        }

        fn snapshot(&self) -> GameSnapshot {
            self.game.snapshot(self.now())
        }

        fn result(&self) -> GameResult {
            match &self.game.phase {
                Phase::Over(result) => result.clone(),
                other => panic!("終局していない: {other:?}"),
            }
        }

        fn over(&self) -> (GameOverReason, Option<Side>, Option<String>) {
            let result = self.result();
            (result.reason, result.winner, result.detail)
        }
    }

    fn text(effect: &Effect) -> String {
        match effect {
            Effect::Emit(GameEvent::TurnChanged { side, clocks, .. }) => {
                format!("turn {side:?} running={}", clocks.running.is_some())
            }
            Effect::Emit(GameEvent::SearchInfo { side, .. }) => format!("info {side:?}"),
            Effect::Emit(GameEvent::MoveDecided {
                side,
                usi_move,
                elapsed_ms,
                clocks,
                ..
            }) => {
                assert_eq!(clocks.running, None);
                format!("move {side:?} {usi_move} {elapsed_ms}ms")
            }
            Effect::Emit(GameEvent::ClockUpdated { .. }) => "clock".to_string(),
            Effect::Emit(GameEvent::Over { result, clocks, .. }) => {
                assert_eq!(clocks.running, None);
                format!("over {:?} {:?}", result.reason, result.winner)
            }
            Effect::Search { side, position, go } => {
                let kind = if go.ponder { "ponder" } else { "search" };
                let moves = position.strip_prefix(HIRATE).expect("開始局面");
                format!("{kind} {side:?}{moves}")
            }
            Effect::Stop(side) => format!("stop {side:?}"),
            Effect::Ponderhit(side) => format!("ponderhit {side:?}"),
            Effect::GameOver { side, result } => format!("gameover {side:?} {result:?}"),
        }
    }

    use GameOverReason::{Aborted, EngineFailure, Resign, Rule, RulingTimeout, Timeout};
    use Side::{Black, White};

    fn humans() -> Bench {
        Bench::new(game(human(), human()))
    }

    /// 先手がエンジン、後手が人の対局。最初の処理は取得済みである
    fn against_engine(ponder: bool) -> Bench {
        let mut bench = Bench::new(game(engine("/e", ponder), human()));
        assert_eq!(bench.effects(), ["turn Black running=true", "search Black"]);
        bench
    }

    /// 先手のエンジンが `3c3d` を予測して先読みをしていて、後手の人の手番である対局
    fn pondering() -> Bench {
        let mut bench = against_engine(true);
        bench.best(Black, "7g7f", Some("3c3d"));
        bench.rule("7g7f").expect("裁定");
        let expected = [
            "move Black 7g7f 0ms",
            "ponder Black moves 7g7f 3c3d",
            "turn White running=true",
        ];
        assert_eq!(bench.effects(), expected);
        bench
    }

    fn detail(text: &str) -> Option<String> {
        Some(text.to_string())
    }

    #[test]
    fn the_first_turn_comes_from_the_position_and_the_initial_moves() {
        let mut settings = game(human(), human());
        assert!(matches!(
            Bench::new(settings.clone()).snapshot().phase,
            GamePhaseView::Thinking { side: Black }
        ));
        settings.initial_moves = vec!["7g7f".to_string()];
        let snapshot = Bench::new(settings.clone()).snapshot();
        assert!(matches!(
            snapshot.phase,
            GamePhaseView::Thinking { side: White }
        ));
        assert_eq!(snapshot.moves, ["7g7f"]);
        settings.start_sfen = HIRATE.replace(" b ", " w ");
        let snapshot = Bench::new(settings).snapshot();
        assert!(matches!(
            snapshot.phase,
            GamePhaseView::Thinking { side: Black }
        ));
        assert_eq!((snapshot.black_name, snapshot.white_name).0, "人");
    }

    #[test]
    fn a_decided_move_waits_for_the_ruling() {
        let mut bench = humans();
        bench.pass(1_500);
        assert_eq!(
            bench.submit(White, "3c3d"),
            Err("it is not White's turn".to_string())
        );
        assert_eq!(bench.submit(Black, "7g7f"), Ok(()));
        let snapshot = bench.snapshot();
        let GamePhaseView::AwaitingRuling {
            last_mover,
            usi_move,
        } = snapshot.phase
        else {
            panic!("裁定を待っていない");
        };
        assert_eq!((last_mover, usi_move.as_str()), (Black, "7g7f"));
        assert_eq!((snapshot.moves.len(), snapshot.clocks.running), (0, None));
        let pending = "a ruling is still pending; retry after continue_game";
        assert_eq!(bench.submit(White, "3c3d"), Err(pending.to_string()));

        // 裁定を待っている間は、時計が動作しない。
        bench.pass(20_000);
        bench.tick();
        bench.rule("7g7f").expect("裁定");
        let expected = [
            "turn Black running=true",
            "move Black 7g7f 1500ms",
            "turn White running=true",
        ];
        assert_eq!(bench.effects(), expected);
        let snapshot = bench.snapshot();
        assert_eq!(snapshot.moves, ["7g7f"]);
        assert_eq!(snapshot.clocks.black.main_ms, 598_500);
        assert_eq!(snapshot.clocks.white.main_ms, 600_000);
        let running = snapshot.clocks.running.expect("動作していない");
        assert_eq!(running.side, White);
        assert_eq!(running.main_zero_at, EPOCH + 21_500 + 600_000);
        assert_eq!(running.byoyomi_zero_at, running.main_zero_at);
    }

    #[test]
    fn a_clock_is_not_running_when_the_wall_clock_is_unknown() {
        let bench = humans();
        let now = Now {
            epoch_ms: None,
            ..bench.now()
        };
        assert_eq!(bench.game.snapshot(now).clocks.running, None);
    }

    #[test]
    fn a_ruling_must_have_all_the_moves() {
        let mut settings = game(human(), human());
        settings.initial_moves = ["7g7f", "3c3d", "2g2f"].map(str::to_string).to_vec();
        let mut bench = Bench::new(settings);
        let refused = Err("not awaiting a ruling".to_string());
        assert_eq!(bench.rule("7g7f 3c3d 2g2f 8c8d"), refused);
        bench.submit(White, "8c8d").expect("指し手");
        let not_plus = |got| {
            Err(format!(
                "move list is not the current one plus 8c8d (have 3 moves, got {got})"
            ))
        };
        assert_eq!(bench.rule("2g2f 8c8d"), not_plus(2));
        assert_eq!(bench.rule(""), not_plus(0));
        assert_eq!(bench.rule("7g7f 3c3d 2g2f"), not_plus(3));
        assert_eq!(bench.rule("7g7f 8c8d 2g2f 8c8d"), not_plus(4));
        let other = "move list does not end with the move just decided (8c8d)";
        assert_eq!(bench.rule("7g7f 3c3d 2g2f 1c1d"), Err(other.to_string()));
        assert!(matches!(
            bench.snapshot().phase,
            GamePhaseView::AwaitingRuling { .. }
        ));
        assert_eq!(bench.rule("7g7f 3c3d 2g2f 8c8d"), Ok(()));
        assert_eq!(bench.snapshot().moves.len(), 4);
    }

    #[test]
    fn the_game_ends_at_the_limit_of_moves() {
        let mut settings = game(human(), human());
        settings.initial_moves = vec!["7g7f".to_string(); 1_999];
        let mut bench = Bench::new(settings);
        let moves = |n: usize| "7g7f ".repeat(n);
        bench.submit(White, "7g7f").expect("2000手目");
        bench.rule(&moves(2_000)).expect("2000手");
        bench.submit(Black, "7g7f").expect("2001手目");
        let wrong = format!("2g2f {}", moves(2_000));
        assert!(bench.rule(&wrong).is_err());
        assert!(!bench.game.is_over());
        assert_eq!(bench.rule(&moves(2_001)), Ok(()));
        let limit = detail("the game reached the 2000 ply limit");
        assert_eq!(bench.over(), (Rule, None, limit));
    }

    #[test]
    fn a_ruling_that_does_not_come_ends_the_game() {
        let mut bench = humans();
        bench.submit(Black, "7g7f").expect("指し手");
        bench.pass(29_999);
        bench.tick();
        assert!(!bench.game.is_over());
        bench.pass(1);
        bench.tick();
        let why = detail("no ruling came back from the app");
        assert_eq!(bench.over(), (RulingTimeout, None, why));
    }

    #[test]
    fn a_human_loses_when_the_time_ends() {
        let mut settings = game(human(), human());
        settings.black_time = time(50, 0, 0);
        let mut bench = Bench::new(settings.clone());
        bench.pass(50);
        bench.tick();
        assert!(!bench.game.is_over());
        bench.pass(1);
        bench.tick();
        assert_eq!(bench.over(), (Timeout, Some(White), None));
        assert_eq!(bench.snapshot().clocks.black.main_ms, 0);

        let mut bench = Bench::new(settings);
        bench.effects();
        bench.pass(51);
        let late = "the clock ran out before the move landed";
        assert_eq!(bench.submit(Black, "7g7f"), Err(late.to_string()));
        assert_eq!(bench.effects(), ["over Timeout Some(White)"]);
        assert_eq!(bench.snapshot().clocks.black.main_ms, 0);
    }

    #[test]
    fn an_engine_loses_on_time_only_when_the_settings_say_so() {
        let mut settings = game(engine("/e", false), human());
        settings.black_time = time(0, 1_000, 0);
        let mut bench = Bench::new(settings.clone());
        bench.effects();
        bench.pass(2_000);
        bench.tick();
        bench.best(Black, "7g7f", None);
        assert_eq!(bench.effects(), ["clock", "move Black 7g7f 2000ms"]);

        settings.enforce_engine_timeout = true;
        let mut by_tick = Bench::new(settings.clone());
        by_tick.pass(2_000);
        by_tick.tick();
        assert_eq!(by_tick.over(), (Timeout, Some(White), None));
        by_tick.best(Black, "7g7f", None);
        assert_eq!(by_tick.over(), (Timeout, Some(White), None));
        let mut by_move = Bench::new(settings);
        by_move.pass(2_000);
        by_move.best(Black, "7g7f", None);
        assert_eq!(by_move.over(), (Timeout, Some(White), None));
    }

    #[test]
    fn the_clock_event_has_an_interval_and_only_in_a_turn() {
        let mut bench = humans();
        bench.effects();
        let mut events = Vec::new();
        for _ in 0..10 {
            bench.pass(100);
            bench.tick();
            events.push(bench.effects().len());
        }
        assert_eq!(events, [0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
        bench.submit(Black, "7g7f").expect("指し手");
        bench.pass(1_000);
        bench.tick();
        bench.act(Action::Abort).expect("中断");
        bench.pass(1_000);
        bench.tick();
        assert_eq!(
            bench.effects(),
            ["move Black 7g7f 1000ms", "over Aborted None"]
        );
    }

    #[test]
    fn a_side_of_an_engine_refuses_the_actions_of_a_human() {
        let mut bench = against_engine(false);
        let refused = Err("this side is played by an engine".to_string());
        assert_eq!(bench.submit(Black, "7g7f"), refused);
        assert_eq!(bench.act(Action::Resign { side: Black }), refused);
        assert!(!bench.game.is_over());
        // 手番ではない人も、投了できる。
        assert_eq!(bench.act(Action::Resign { side: White }), Ok(()));
        assert_eq!(bench.over(), (Resign, Some(Black), None));
    }

    #[test]
    fn an_action_after_the_end_is_refused() {
        let mut bench = humans();
        let end = Action::EndByRule {
            winner: Some(Black),
            detail: Some("詰み".to_string()),
        };
        assert_eq!(bench.act(end.clone()), Ok(()));
        assert_eq!(bench.over(), (Rule, Some(Black), detail("詰み")));
        let submit = Action::SubmitMove {
            side: Black,
            usi_move: "7g7f".to_string(),
        };
        let moves = vec!["7g7f".to_string()];
        for action in [
            end,
            submit,
            Action::Continue { moves },
            Action::Resign { side: White },
            Action::Abort,
        ] {
            assert_eq!(bench.act(action), Err("game is already over".to_string()));
        }
        bench.pass(3_600_000);
        bench.tick();
        let expected = ["turn Black running=true", "over Rule Some(Black)"];
        assert_eq!(bench.effects(), expected);
    }

    #[test]
    fn the_detail_is_shortened() {
        let mut bench = humans();
        let end = Action::EndByRule {
            winner: Some(Black),
            detail: Some("あ".repeat(300_000)),
        };
        bench.act(end).expect("長い説明");
        let kept = bench.result().detail.expect("説明");
        assert_eq!(kept, format!("{}…", "あ".repeat(512)));
        let mut bench = against_engine(false);
        bench.ended(Black, SearchOutcome::Failed("x".repeat(300_000)));
        assert_eq!(bench.result().detail.expect("説明").chars().count(), 513);
    }

    #[test]
    fn a_best_move_is_the_move_of_the_engine() {
        let mut bench = against_engine(false);
        bench.pass(10);
        bench.info(Black);
        bench.best(Black, "7g7f", Some("3c3d"));
        bench.rule("7g7f").expect("裁定");
        bench.submit(White, "3c3d").expect("指し手");
        bench.rule("7g7f 3c3d").expect("裁定");
        let expected = [
            "info Black",
            "move Black 7g7f 10ms",
            "turn White running=true",
            "move White 3c3d 0ms",
            "search Black moves 7g7f 3c3d",
            "turn Black running=true",
        ];
        assert_eq!(bench.effects(), expected);
    }

    #[test]
    fn an_engine_can_end_the_game() {
        let bad = "engine returned an unusable bestmove: move is empty";
        let empty = SearchOutcome::Move {
            usi: String::new(),
            ponder: None,
        };
        let died = SearchOutcome::Failed("engine stopped responding".to_string());
        let cases = [
            (SearchOutcome::Resign, (Resign, Some(White), None)),
            (
                SearchOutcome::DeclareWin,
                (GameOverReason::DeclareWin, Some(Black), None),
            ),
            (empty, (EngineFailure, Some(White), detail(bad))),
            (
                died,
                (
                    EngineFailure,
                    Some(White),
                    detail("engine stopped responding"),
                ),
            ),
        ];
        for (outcome, expected) in cases {
            let mut bench = against_engine(false);
            bench.ended(Black, outcome);
            assert_eq!(bench.over(), expected);
            let told = match expected.1 {
                Some(Black) => "gameover Black Win",
                _ => "gameover Black Lose",
            };
            assert_eq!(bench.effects()[1..], [told]);
        }
    }

    #[test]
    fn a_silent_engine_loses_before_its_time_ends() {
        let not_answering = detail("the engine did not answer in time");
        let mut settings = game(engine("/e", false), human());
        settings.enforce_engine_timeout = true;
        settings.black_time = time(30_000, 0, 0);
        let mut bench = Bench::new(settings);
        bench.info(Black);
        bench.pass(30_001);
        bench.tick();
        assert_eq!(
            bench.over(),
            (EngineFailure, Some(White), not_answering.clone())
        );

        // 相手の手番の間だけ `info` を返したエンジンも、同じ時間で判定する。
        let mut bench = pondering();
        bench.info(Black);
        assert_eq!(bench.effects(), Vec::<String>::new());
        bench.submit(White, "3c3d").expect("指し手");
        bench.rule("7g7f 3c3d").expect("裁定");
        bench.ponderhit(Black, true);
        bench.pass(29_999);
        bench.tick();
        assert!(!bench.game.is_over());
        bench.info(Black);
        bench.pass(29_999);
        bench.tick();
        assert!(!bench.game.is_over());
        bench.pass(1);
        bench.tick();
        assert_eq!(bench.over(), (EngineFailure, Some(White), not_answering));
    }

    #[test]
    fn an_expected_move_continues_the_pondering() {
        let mut bench = pondering();
        bench.submit(White, "3c3d").expect("指し手");
        bench.pass(5_000);
        bench.rule("7g7f 3c3d").expect("裁定");
        assert_eq!(bench.effects(), ["move White 3c3d 0ms", "ponderhit Black"]);
        assert_eq!(bench.snapshot().clocks.running, None);
        bench.ponderhit(Black, true);
        bench.pass(700);
        bench.info(Black);
        bench.best(Black, "2g2f", None);
        let expected = [
            "turn Black running=true",
            "info Black",
            "move Black 2g2f 700ms",
        ];
        assert_eq!(bench.effects(), expected);
    }

    #[test]
    fn an_unexpected_move_stops_the_pondering_before_the_search() {
        let mut bench = pondering();
        bench.submit(White, "8c8d").expect("指し手");
        bench.rule("7g7f 8c8d").expect("裁定");
        let expected = [
            "move White 8c8d 0ms",
            "stop Black",
            "turn Black running=false",
        ];
        assert_eq!(bench.effects(), expected);

        // 停止を待っている間は、時計が動作しない。停止した探索の結果は使用しない。
        bench.pass(4_000);
        bench.info(Black);
        assert_eq!(bench.snapshot().clocks.running, None);
        bench.best(Black, "9i9h", None);
        assert_eq!(bench.effects(), ["search Black moves 7g7f 8c8d"]);
        bench.pass(300);
        bench.best(Black, "2g2f", None);
        assert_eq!(bench.effects(), ["move Black 2g2f 300ms"]);
        assert_eq!(bench.snapshot().clocks.black.main_ms, 599_700);
    }

    #[test]
    fn a_resignation_of_a_stopped_search_is_not_used() {
        let mut bench = pondering();
        bench.submit(White, "8c8d").expect("指し手");
        bench.rule("7g7f 8c8d").expect("裁定");
        bench.ended(Black, SearchOutcome::Resign);
        assert!(!bench.game.is_over());
        assert!(bench
            .effects()
            .contains(&"search Black moves 7g7f 8c8d".to_string()));
    }

    #[test]
    fn a_ponderhit_that_is_not_sent_starts_the_search_again() {
        let mut bench = pondering();
        bench.submit(White, "3c3d").expect("指し手");
        bench.rule("7g7f 3c3d").expect("裁定");
        bench.effects();
        bench.ponderhit(Black, false);
        assert_eq!(bench.effects(), ["stop Black", "turn Black running=false"]);
        bench.ended(Black, SearchOutcome::Stopped);
        assert_eq!(bench.effects(), ["search Black moves 7g7f 3c3d"]);
    }

    #[test]
    fn a_result_of_the_pondering_is_not_a_move() {
        let mut bench = pondering();
        bench.best(Black, "2g2f", None);
        assert!(matches!(
            bench.snapshot().phase,
            GamePhaseView::Thinking { side: White }
        ));
        bench.submit(White, "3c3d").expect("指し手");
        bench.rule("7g7f 3c3d").expect("裁定");
        let expected = [
            "move White 3c3d 0ms",
            "search Black moves 7g7f 3c3d",
            "turn Black running=true",
        ];
        assert_eq!(bench.effects(), expected);
    }

    #[test]
    fn an_unusable_expected_move_is_ignored() {
        let mut bench = against_engine(true);
        bench.best(Black, "7g7f", Some("too long to be a move"));
        bench.rule("7g7f").expect("裁定");
        let expected = ["move Black 7g7f 0ms", "turn White running=true"];
        assert_eq!(bench.effects(), expected);
    }

    #[test]
    fn an_engine_that_dies_while_pondering_ends_the_game() {
        let mut bench = pondering();
        let why = "engine stopped responding".to_string();
        bench.ended(Black, SearchOutcome::Failed(why.clone()));
        assert_eq!(bench.over(), (EngineFailure, Some(White), Some(why)));
    }

    #[test]
    fn an_engine_that_does_not_stop_loses_without_gameover() {
        let not_stopping = detail("the engine did not stop searching in time");
        let mut bench = pondering();
        bench.submit(White, "8c8d").expect("指し手");
        bench.rule("7g7f 8c8d").expect("裁定");
        bench.effects();
        bench.pass(5_000);
        bench.ended(Black, SearchOutcome::StopUnanswered);
        assert_eq!(
            bench.over(),
            (EngineFailure, Some(White), not_stopping.clone())
        );
        assert_eq!(bench.effects(), ["over EngineFailure Some(White)"]);

        let mut bench = pondering();
        bench.submit(White, "8c8d").expect("指し手");
        bench.rule("7g7f 8c8d").expect("裁定");
        bench.pass(10_000);
        bench.tick();
        assert_eq!(bench.over(), (EngineFailure, Some(White), not_stopping));
    }

    #[test]
    fn gameover_waits_for_the_search_to_end() {
        let mut bench = Bench::new(game(engine("/a", false), engine("/b", false)));
        bench.effects();
        bench.act(Action::Abort).expect("中断");
        assert_eq!(bench.over(), (Aborted, None, None));
        let expected = ["stop Black", "over Aborted None", "gameover White Draw"];
        assert_eq!(bench.effects(), expected);
        bench.info(Black);
        assert_eq!(bench.effects(), Vec::<String>::new());
        bench.ended(Black, SearchOutcome::Stopped);
        assert_eq!(bench.effects(), ["gameover Black Draw"]);

        let mut bench = against_engine(false);
        bench.act(Action::Abort).expect("中断");
        bench.ended(Black, SearchOutcome::StopUnanswered);
        assert_eq!(bench.effects(), ["stop Black", "over Aborted None"]);
    }

    #[test]
    fn a_game_that_ends_while_stopping_starts_no_search() {
        let mut bench = pondering();
        bench.submit(White, "8c8d").expect("指し手");
        bench.rule("7g7f 8c8d").expect("裁定");
        bench.effects();
        bench.act(Action::Abort).expect("中断");
        bench.ended(Black, SearchOutcome::Stopped);
        assert_eq!(
            bench.effects(),
            ["over Aborted None", "gameover Black Draw"]
        );
    }

    #[test]
    fn an_idle_engine_is_told_the_result() {
        for (winner, told) in [(Some(Black), "Win"), (Some(White), "Lose"), (None, "Draw")] {
            let mut bench = against_engine(false);
            bench.best(Black, "7g7f", None);
            let detail = None;
            bench
                .act(Action::EndByRule { winner, detail })
                .expect("裁定");
            let expected = [
                "move Black 7g7f 0ms".to_string(),
                format!("over Rule {winner:?}"),
                format!("gameover Black {told}"),
            ];
            assert_eq!(bench.effects(), expected);
        }
    }
}
