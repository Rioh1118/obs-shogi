//! 対局の Tauri コマンドとイベントで、フロントエンドと交換する型と、受け取った値の形式の検査。USI の行に含め
//! られる形式と上限を隠蔽する。将棋のルールは検査しない。

use serde::{Deserialize, Serialize};

use crate::engine::logging::shown;
use crate::engine::options::{breaks_usi_line, validate_selection, MAX_WIRE_FIELD};
use crate::engine::wire::{AnalysisResult, BookChoice, SetOptionValue};

/// 1局の指し手の数の上限。棋譜の開始局面からの指し手を数える
pub const MAX_PLIES: usize = 2000;

/// `TimeLimit` の1つの項目の上限
pub const MAX_TIME_MS: u64 = 24 * 60 * 60 * 1000;

/// 対局者の名前の長さの上限
pub const MAX_NAME_BYTES: usize = 128;

const MAX_ID_BYTES: usize = 48;

const MAX_USI_MOVE_BYTES: usize = 8;

/// 対局の識別子。値は、フロントエンドから受け取る場合は検査していない。
///
/// `Display` は、制御文字を置き換えて、長さを制限する。
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, ts_rs::TS)]
#[serde(transparent)]
#[ts(type = "string & { readonly __rustType: \"GameId\" }")]
pub struct GameId(String);

impl GameId {
    pub fn new(value: String) -> Self {
        Self(value)
    }

    /// アプリを終了するまで保持する値に使用してよい長さかどうかを返す。
    pub fn is_safe_to_retain(&self) -> bool {
        self.0.len() <= MAX_ID_BYTES
    }
}

impl std::fmt::Display for GameId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let mut used = 0;
        for ch in self.0.chars() {
            let out = if ch.is_control() { '\u{fffd}' } else { ch };
            if used + out.len_utf8() > MAX_ID_BYTES {
                return f.write_str("…");
            }
            used += out.len_utf8();
            write!(f, "{out}")?;
        }
        Ok(())
    }
}

/// 先手または後手
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Black,
    White,
}

impl Side {
    pub fn opponent(self) -> Side {
        match self {
            Side::Black => Side::White,
            Side::White => Side::Black,
        }
    }

    pub fn index(self) -> usize {
        match self {
            Side::Black => 0,
            Side::White => 1,
        }
    }

    fn from_sfen_token(token: &str) -> Option<Side> {
        match token {
            "b" => Some(Side::Black),
            "w" => Some(Side::White),
            _ => None,
        }
    }
}

/// `Side::index` の順の、2つの対局者
pub const SIDES: [Side; 2] = [Side::Black, Side::White];

/// 対局者の設定
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PlayerSpec {
    Human {
        name: String,
    },
    Engine {
        name: String,
        engine_path: String,
        /// `None` の場合は、実行ファイルのフォルダを使用する
        #[ts(optional = nullable)]
        work_dir: Option<String>,
        /// 利用者が指定した値。送る順序は、エンジンの定義の順序である。評価関数と定跡は含めないで、`eval_path` と
        /// `book` で指定する
        #[serde(default)]
        #[ts(optional, as = "Option<Vec<SetOptionValue>>")]
        options: Vec<SetOptionValue>,
        /// ファイルまたはフォルダの絶対パス
        #[serde(default)]
        #[ts(optional = nullable)]
        eval_path: Option<String>,
        #[serde(default)]
        #[ts(optional = nullable)]
        book: Option<BookChoice>,
        /// 相手の手番の間も、エンジンに探索させるかどうか
        #[serde(default)]
        #[ts(optional, as = "Option<bool>")]
        ponder: bool,
    },
}

impl PlayerSpec {
    pub fn name(&self) -> &str {
        match self {
            PlayerSpec::Human { name } | PlayerSpec::Engine { name, .. } => name,
        }
    }

    pub fn is_engine(&self) -> bool {
        matches!(self, PlayerSpec::Engine { .. })
    }

    /// 相手の手番の間も探索するエンジンかどうかを返す。
    pub fn ponders(&self) -> bool {
        matches!(self, PlayerSpec::Engine { ponder: true, .. })
    }

    fn validate(&self, side: Side) -> Result<(), String> {
        let name = self.name();
        if name.len() > MAX_NAME_BYTES {
            return Err(format!(
                "{side:?} name is {} bytes ({} chars); the limit is {MAX_NAME_BYTES} bytes",
                name.len(),
                name.chars().count()
            ));
        }
        match self {
            PlayerSpec::Human { .. } => Ok(()),
            PlayerSpec::Engine {
                options,
                eval_path,
                book,
                ..
            } => validate_selection(options, eval_path.as_deref(), book.as_ref())
                .map_err(|e| format!("{side:?}: {e}")),
        }
    }
}

/// 1つの対局者の持ち時間の設定。単位はミリ秒である
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct TimeLimit {
    pub main_ms: u64,
    pub byoyomi_ms: u64,
    /// 指し手を決定するたびに追加する時間。最初の手番の残り時間にも含める
    pub increment_ms: u64,
}

impl TimeLimit {
    fn validate(&self) -> Result<(), String> {
        if self.byoyomi_ms > 0 && self.increment_ms > 0 {
            return Err("byoyomi and increment cannot be used together".to_string());
        }
        if self.main_ms == 0 && self.byoyomi_ms == 0 && self.increment_ms == 0 {
            return Err("time limit must set at least one of main/byoyomi/increment".to_string());
        }
        for (name, value) in [
            ("main", self.main_ms),
            ("byoyomi", self.byoyomi_ms),
            ("increment", self.increment_ms),
        ] {
            if value > MAX_TIME_MS {
                return Err(format!("{name} time must not exceed {MAX_TIME_MS} ms"));
            }
        }
        Ok(())
    }
}

/// 1局の設定
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GameSettings {
    pub black: PlayerSpec,
    pub white: PlayerSpec,
    pub black_time: TimeLimit,
    pub white_time: TimeLimit,
    /// 棋譜の開始局面の SFEN。`startpos` は使用できない
    pub start_sfen: String,
    /// 棋譜の開始局面から、対局を開始する局面までの指し手
    #[serde(default)]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub initial_moves: Vec<String>,
    /// エンジンの時間切れを負けにするかどうか。人の時間切れは、常に負けになる
    #[serde(default)]
    #[ts(optional, as = "Option<bool>")]
    pub enforce_engine_timeout: bool,
}

impl GameSettings {
    pub fn player(&self, side: Side) -> &PlayerSpec {
        match side {
            Side::Black => &self.black,
            Side::White => &self.white,
        }
    }

    /// 棋譜の開始局面から `played` 手を指した後の手番を返す。`validate` で検査済みの設定に使用する。
    pub fn side_after(&self, played: usize) -> Side {
        let token = self.start_sfen.split_whitespace().nth(1);
        let first = token.and_then(Side::from_sfen_token).unwrap_or(Side::Black);
        if played.is_multiple_of(2) {
            first
        } else {
            first.opponent()
        }
    }

    /// エンジンを起動する前に確認できる条件を検査する。評価関数と定跡のファイルの有無と、指し手が合法手であるか
    /// どうかは検査しない。
    ///
    /// # エラー
    ///
    /// 使用できない値の説明を返す。
    pub fn validate(&self) -> Result<(), String> {
        let (black, white) = (&self.black_time, &self.white_time);
        black.validate().map_err(|e| format!("black: {e}"))?;
        white.validate().map_err(|e| format!("white: {e}"))?;
        let uses_byoyomi = black.byoyomi_ms > 0 || white.byoyomi_ms > 0;
        let uses_increment = black.increment_ms > 0 || white.increment_ms > 0;
        if uses_byoyomi && uses_increment {
            return Err("byoyomi and increment cannot be mixed between the two sides".to_string());
        }

        for side in SIDES {
            self.player(side).validate(side)?;
        }

        validate_start_sfen(&self.start_sfen)?;
        if self.initial_moves.len() >= MAX_PLIES {
            return Err(format!(
                "initial_moves has {} moves; the limit is {} (one move must be playable)",
                self.initial_moves.len(),
                MAX_PLIES - 1
            ));
        }
        self.initial_moves
            .iter()
            .try_for_each(|mv| validate_usi_move(mv))
    }
}

/// 終局の理由
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum GameOverReason {
    /// 人の投了、または `bestmove resign`
    Resign,
    /// `bestmove win`。入玉宣言の条件は検査していない
    DeclareWin,
    Timeout,
    /// エンジンが終了した、応答しない、または使用できない指し手を返した
    EngineFailure,
    /// 終局の裁定を受け取ったか、指し手の数が上限を超えた
    Rule,
    /// 利用者の中断、対局を閉じる操作、アプリの終了
    Aborted,
    /// 上限の時間までに、裁定が届かなかった
    RulingTimeout,
}

/// 終局の結果
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GameResult {
    /// `None` は、引き分けまたは勝敗なしである
    pub winner: Option<Side>,
    pub reason: GameOverReason,
    /// 理由の説明。長さは制限済みである
    pub detail: Option<String>,
}

/// 1つの対局者の時計の表示の値
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct ClockView {
    /// 残りの持ち時間。手番の経過時間は、指し手の決定または終局まで反映しない
    pub main_ms: u64,
    /// 秒読みの設定の値
    pub byoyomi_ms: u64,
}

/// 動作している時計。時刻は UNIX エポックからのミリ秒で、表示だけに使用する
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct RunningClock {
    pub side: Side,
    /// 持ち時間が0になる時刻。0になった後は、過去の時刻である
    pub main_zero_at: u64,
    /// 秒読みが0になる時刻。持ち時間が残っている間は、現在の時刻との差が `ClockView::byoyomi_ms` を超える
    pub byoyomi_zero_at: u64,
}

/// 2つの対局者の時計の状態
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct ClocksView {
    pub black: ClockView,
    pub white: ClockView,
    /// `None` は、時計が動作していないことを示す。裁定を待っている場合と、終局した場合の他に、手番の途中でも、停止した
    /// 探索の `bestmove` を待っている場合と、現在の時刻を取得できない場合は `None` になる
    pub running: Option<RunningClock>,
}

/// 対局の状態
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(
    tag = "phase",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GamePhaseView {
    Thinking {
        side: Side,
    },
    /// 指し手が決定して、裁定を待っている
    AwaitingRuling {
        last_mover: Side,
        usi_move: String,
    },
    Over {
        result: GameResult,
    },
}

/// ある時点の対局の状態
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GameSnapshot {
    pub game_id: GameId,
    pub black_name: String,
    pub white_name: String,
    pub phase: GamePhaseView,
    /// 棋譜の開始局面からの指し手。裁定を待っている指し手は含まない
    pub moves: Vec<String>,
    pub clocks: ClocksView,
}

/// 対局が発行するイベント
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GameEvent {
    /// 手番の対局者の指し手を待つ状態になった
    TurnChanged {
        game_id: GameId,
        side: Side,
        clocks: ClocksView,
    },
    /// 手番のエンジンの探索の途中経過。相手の手番の間の探索では発行しない
    SearchInfo {
        game_id: GameId,
        side: Side,
        result: AnalysisResult,
    },
    /// 指し手が決定した。裁定が届くまで、次の手番を開始しない
    MoveDecided {
        game_id: GameId,
        side: Side,
        usi_move: String,
        elapsed_ms: u64,
        clocks: ClocksView,
    },
    ClockUpdated {
        game_id: GameId,
        clocks: ClocksView,
    },
    /// 終局した。1局に1回だけ発行して、その後は、同じ対局のイベントを発行しない
    Over {
        game_id: GameId,
        result: GameResult,
        clocks: ClocksView,
    },
}

impl GameEvent {
    /// この対局の最後のイベントかどうかを返す。
    pub fn is_terminal(&self) -> bool {
        match self {
            GameEvent::Over { .. } => true,
            GameEvent::TurnChanged { .. }
            | GameEvent::SearchInfo { .. }
            | GameEvent::MoveDecided { .. }
            | GameEvent::ClockUpdated { .. } => false,
        }
    }
}

fn validate_start_sfen(sfen: &str) -> Result<(), String> {
    if breaks_usi_line(sfen) {
        return Err("start_sfen contains a forbidden control character".to_string());
    }
    if sfen.len() > MAX_WIRE_FIELD {
        return Err(format!(
            "start_sfen is {} bytes; the limit is {MAX_WIRE_FIELD}",
            sfen.len()
        ));
    }
    let fields: Vec<&str> = sfen.split_whitespace().collect();
    if fields.first() == Some(&"startpos") {
        return Err("start_sfen must be a full SFEN, not \"startpos\"".to_string());
    }
    let &[board, side, _hands, ply] = fields.as_slice() else {
        return Err(format!(
            "start_sfen must have 4 fields (board, side, hands, ply), got {}",
            fields.len()
        ));
    };
    if board.split('/').count() != 9 {
        return Err("start_sfen board must have 9 ranks separated by '/'".to_string());
    }
    if Side::from_sfen_token(side).is_none() {
        return Err("start_sfen must have \"b\" or \"w\" as its second field".to_string());
    }
    if ply.parse::<u32>().is_err() {
        return Err("start_sfen ply must be a number".to_string());
    }
    Ok(())
}

/// 指し手の長さと文字を検査する。合法手であるかどうかは検査しない。
///
/// # エラー
///
/// 長さが制限済みで、制御文字を含まない説明を返す。
pub fn validate_usi_move(usi_move: &str) -> Result<(), String> {
    if usi_move.is_empty() {
        return Err("move is empty".to_string());
    }
    if usi_move.len() > MAX_USI_MOVE_BYTES {
        return Err(format!(
            "move is too long: {} bytes; the limit is {MAX_USI_MOVE_BYTES}",
            usi_move.len()
        ));
    }
    if !usi_move.chars().all(|c| c.is_ascii_graphic()) {
        let shown = shown(usi_move, MAX_USI_MOVE_BYTES);
        return Err(format!("move has an unusable shape: {shown}"));
    }
    Ok(())
}

/// 文に含めた場合に最も長くなる識別子を返す。
#[cfg(test)]
pub fn longest_id_in_text() -> GameId {
    GameId::new("\n".repeat(MAX_ID_BYTES))
}

#[cfg(test)]
pub mod sample {
    //! 対局のテストで使用する設定。

    use super::*;

    pub const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

    pub fn time(main_ms: u64, byoyomi_ms: u64, increment_ms: u64) -> TimeLimit {
        TimeLimit {
            main_ms,
            byoyomi_ms,
            increment_ms,
        }
    }

    pub fn human() -> PlayerSpec {
        PlayerSpec::Human {
            name: "人".to_string(),
        }
    }

    pub fn engine(path: &str, ponder: bool) -> PlayerSpec {
        PlayerSpec::Engine {
            name: "エンジン".to_string(),
            engine_path: path.to_string(),
            work_dir: None,
            options: Vec::new(),
            eval_path: None,
            book: None,
            ponder,
        }
    }

    /// 持ち時間が10分の、平手の対局
    pub fn game(black: PlayerSpec, white: PlayerSpec) -> GameSettings {
        GameSettings {
            black,
            white,
            black_time: time(600_000, 0, 0),
            white_time: time(600_000, 0, 0),
            start_sfen: HIRATE.to_string(),
            initial_moves: Vec::new(),
            enforce_engine_timeout: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, to_value};

    use super::sample::{engine, game, human, time, HIRATE};
    use super::*;

    fn text(settings: &GameSettings) -> String {
        settings.validate().err().unwrap_or_default()
    }

    fn with(change: impl FnOnce(&mut GameSettings)) -> GameSettings {
        let mut settings = game(human(), human());
        change(&mut settings);
        settings
    }

    #[test]
    fn every_pair_of_usable_time_limits_is_accepted() {
        let pairs = [
            (time(600_000, 0, 0), time(300_000, 0, 0)),
            (time(0, 60_000, 0), time(0, 30_000, 0)),
            (time(600_000, 30_000, 0), time(600_000, 0, 0)),
            (time(300_000, 0, 10_000), time(300_000, 0, 5_000)),
            (time(0, 0, 10_000), time(MAX_TIME_MS, 0, 0)),
        ];
        for (black_time, white_time) in pairs {
            let settings = with(|settings| {
                settings.black_time = black_time;
                settings.white_time = white_time;
            });
            assert_eq!(text(&settings), "", "{black_time:?} {white_time:?}");
        }
    }

    #[test]
    fn an_unusable_time_limit_is_refused_with_the_side() {
        let both = "byoyomi and increment cannot be used together";
        let none = "time limit must set at least one of main/byoyomi/increment";
        let cases = [
            (time(1, 1, 1), both.to_string()),
            (time(0, 0, 0), none.to_string()),
            (time(MAX_TIME_MS + 1, 0, 0), over("main")),
            (time(0, MAX_TIME_MS + 1, 0), over("byoyomi")),
            (time(0, 0, MAX_TIME_MS + 1), over("increment")),
        ];
        fn over(item: &str) -> String {
            format!("{item} time must not exceed 86400000 ms")
        }
        for (limit, why) in cases {
            let black = with(|settings| settings.black_time = limit);
            assert_eq!(text(&black), format!("black: {why}"));
            let white = with(|settings| settings.white_time = limit);
            assert_eq!(text(&white), format!("white: {why}"));
        }
        let (byoyomi, increment) = (time(0, 30_000, 0), time(0, 0, 5_000));
        for (black_time, white_time) in [(byoyomi, increment), (increment, byoyomi)] {
            let mixed = with(|settings| {
                settings.black_time = black_time;
                settings.white_time = white_time;
            });
            assert_eq!(
                text(&mixed),
                "byoyomi and increment cannot be mixed between the two sides"
            );
        }
    }

    #[test]
    fn the_start_position_is_checked_as_four_fields() {
        let board = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL";
        let four =
            |got| format!("start_sfen must have 4 fields (board, side, hands, ply), got {got}");
        let ranks = "start_sfen board must have 9 ranks separated by '/'".to_string();
        let side = "start_sfen must have \"b\" or \"w\" as its second field".to_string();
        let cases = [
            (HIRATE.to_string(), String::new()),
            (format!("{board} w - 42"), String::new()),
            (format!("{board} b P2p 1"), String::new()),
            (
                "startpos".to_string(),
                "start_sfen must be a full SFEN, not \"startpos\"".to_string(),
            ),
            (board.to_string(), four(1)),
            (format!("{board} b -"), four(3)),
            (format!("{board} b - 1 moves"), four(5)),
            ("9/9 b - 1".to_string(), ranks),
            (format!("{board} x - 1"), side),
            (
                format!("{board} b - one"),
                "start_sfen ply must be a number".to_string(),
            ),
            (
                format!("{HIRATE}\n"),
                "start_sfen contains a forbidden control character".to_string(),
            ),
            ("x".repeat(8_192), four(1)),
            (
                "x".repeat(8_193),
                "start_sfen is 8193 bytes; the limit is 8192".to_string(),
            ),
        ];
        for (sfen, why) in cases {
            let settings = with(|settings| settings.start_sfen = sfen.clone());
            assert_eq!(text(&settings), why, "{sfen:.80}");
        }
    }

    #[test]
    fn a_player_with_values_that_cannot_be_sent_is_refused() {
        let refused = |options: Vec<SetOptionValue>, eval: Option<&str>, book: Option<&str>| {
            let player = PlayerSpec::Engine {
                name: "エンジン".to_string(),
                engine_path: "/e".to_string(),
                work_dir: None,
                options,
                eval_path: eval.map(str::to_string),
                book: book.map(|path| BookChoice {
                    path: path.to_string(),
                    use_in_analysis: false,
                }),
                ponder: false,
            };
            text(&game(player, human()))
        };
        let option = |value: &str| SetOptionValue {
            name: "EvalDir".to_string(),
            value: value.to_string(),
        };
        let long = "x".repeat(8_193);
        let error = |why: &str| format!("Black: Invalid engine state: {why}");
        assert_eq!(
            refused(vec![option("x"); 32], Some("/eval"), Some("/book.db")),
            ""
        );
        assert_eq!(
            refused(vec![option("x"); 129], None, None),
            error("129 options; the limit is 128")
        );
        assert_eq!(
            refused(vec![option(&long)], None, None),
            error("option 'EvalDir' is longer than 8192 bytes")
        );
        assert_eq!(
            refused(vec![option("a\nquit")], None, None),
            error("option 'EvalDir' contains a forbidden control character")
        );
        assert_eq!(
            refused(Vec::new(), Some("a\nquit"), None),
            error("option '(evaluation)' contains a forbidden control character")
        );
        assert_eq!(
            refused(Vec::new(), None, Some(&long)),
            error("option '(book)' is longer than 8192 bytes")
        );
    }

    #[test]
    fn a_name_is_limited_in_bytes() {
        let named = |name: &str| {
            let name = name.to_string();
            text(&with(|settings| {
                settings.black = PlayerSpec::Human { name }
            }))
        };
        for name in [
            "Kristallweizen-Kai-Ultimate-2021 (YaneuraOu NNUE 6.00 64AVX2)",
            "第4期叡王戦本戦 佐々木大地七段",
        ] {
            assert_eq!(named(name), "");
        }
        assert_eq!(named(&"x".repeat(128)), "");
        assert_eq!(
            named(&"x".repeat(129)),
            "Black name is 129 bytes (129 chars); the limit is 128 bytes"
        );
    }

    #[test]
    fn one_move_must_be_playable_after_the_initial_moves() {
        let moves = |n| with(|settings| settings.initial_moves = vec!["7g7f".to_string(); n]);
        assert_eq!(text(&moves(1_999)), "");
        assert_eq!(
            text(&moves(2_000)),
            "initial_moves has 2000 moves; the limit is 1999 (one move must be playable)"
        );
        let bad = with(|settings| settings.initial_moves = vec!["7 7f".to_string()]);
        assert!(text(&bad).starts_with("move has an unusable shape"));
    }

    #[test]
    fn the_shape_of_a_move_is_checked_but_not_its_legality() {
        for usi_move in ["7g7f", "8h2b+", "P*5e", "5a5b", "1a1a", "12345678"] {
            assert_eq!(validate_usi_move(usi_move), Ok(()));
        }
        let why = |usi_move: &str| validate_usi_move(usi_move).expect_err("受け付けた");
        assert_eq!(why(""), "move is empty");
        assert_eq!(
            why("123456789"),
            "move is too long: 9 bytes; the limit is 8"
        );
        assert_eq!(
            why(&"x".repeat(300_000)),
            "move is too long: 300000 bytes; the limit is 8"
        );
        for control in (0..0x20_u8).chain([b' ', 0x7f]) {
            let text = why(&format!("7g{}", char::from(control)));
            assert!(
                text.starts_with("move has an unusable shape: 7g"),
                "{text:?}"
            );
            assert!(!text.contains(char::is_control), "{text:?}");
        }
        assert!(why("７六").starts_with("move has an unusable shape: "));
    }

    #[test]
    fn a_game_id_in_text_is_bounded_and_has_no_control_characters() {
        let limit = MAX_ID_BYTES + '…'.len_utf8();
        let long = GameId::new("x".repeat(10_000)).to_string();
        assert_eq!(long.len(), limit);
        let longest = longest_id_in_text().to_string();
        assert_eq!(longest.len(), limit);
        assert!(!longest.contains('\n'));
        let id = uuid::Uuid::new_v4().to_string();
        assert_eq!(GameId::new(id.clone()).to_string(), id);
    }

    #[test]
    fn the_settings_keep_their_json_form() {
        let mut settings = game(human(), engine("/e", true));
        if let PlayerSpec::Engine { options, .. } = &mut settings.white {
            *options = ["EvalDir", "EvalFile", "Threads"]
                .map(|name| SetOptionValue {
                    name: name.to_string(),
                    value: "1".to_string(),
                })
                .to_vec();
        }
        let limit = json!({ "mainMs": 600_000, "byoyomiMs": 0, "incrementMs": 0 });
        let options = json!([
            { "name": "EvalDir", "value": "1" },
            { "name": "EvalFile", "value": "1" },
            { "name": "Threads", "value": "1" },
        ]);
        let expected = json!({
            "black": { "kind": "human", "name": "人" },
            "white": {
                "kind": "engine", "name": "エンジン", "enginePath": "/e", "workDir": null,
                "options": options, "evalPath": null, "book": null, "ponder": true,
            },
            "blackTime": limit, "whiteTime": limit, "startSfen": HIRATE,
            "initialMoves": [], "enforceEngineTimeout": false,
        });
        let written = to_value(&settings).expect("JSON");
        assert_eq!(written, expected);
        let read: GameSettings = serde_json::from_value(written).expect("読み取れない");
        assert_eq!(to_value(read).expect("JSON"), expected);
    }

    #[test]
    fn the_optional_settings_can_be_omitted() {
        let limit = json!({ "mainMs": 600_000, "byoyomiMs": 0, "incrementMs": 0 });
        let written = json!({
            "black": { "kind": "human", "name": "人" },
            "white": { "kind": "engine", "name": "エンジン", "enginePath": "/e" },
            "blackTime": limit, "whiteTime": limit, "startSfen": HIRATE,
        });
        let read: GameSettings = serde_json::from_value(written).expect("読み取れない");
        let expected = game(human(), engine("/e", false));
        let json = |settings| to_value(settings).expect("JSON");
        assert_eq!(json(read), json(expected));
    }

    #[test]
    fn the_events_and_the_state_keep_their_json_form() {
        let clocks = ClocksView {
            black: ClockView {
                main_ms: 1,
                byoyomi_ms: 2,
            },
            white: ClockView {
                main_ms: 3,
                byoyomi_ms: 4,
            },
            running: Some(RunningClock {
                side: Side::Black,
                main_zero_at: 5,
                byoyomi_zero_at: 6,
            }),
        };
        let clocks_json = json!({
            "black": { "mainMs": 1, "byoyomiMs": 2 },
            "white": { "mainMs": 3, "byoyomiMs": 4 },
            "running": { "side": "black", "mainZeroAt": 5, "byoyomiZeroAt": 6 },
        });
        let game_id = GameId::new("g".to_string());
        let result = GameResult {
            winner: Some(Side::Black),
            reason: GameOverReason::DeclareWin,
            detail: None,
        };
        let result_json = json!({ "winner": "black", "reason": "declareWin", "detail": null });
        let (side, id) = (Side::White, || game_id.clone());
        let events = [
            (
                GameEvent::TurnChanged {
                    game_id: id(),
                    side,
                    clocks,
                },
                json!({ "type": "turnChanged", "gameId": "g", "side": "white", "clocks": clocks_json }),
            ),
            (
                GameEvent::SearchInfo {
                    game_id: id(),
                    side,
                    result: AnalysisResult::default(),
                },
                json!({ "type": "searchInfo", "gameId": "g", "side": "white",
                    "result": to_value(AnalysisResult::default()).expect("JSON") }),
            ),
            (
                GameEvent::MoveDecided {
                    game_id: id(),
                    side,
                    usi_move: "7g7f".to_string(),
                    elapsed_ms: 5,
                    clocks,
                },
                json!({ "type": "moveDecided", "gameId": "g", "side": "white",
                    "usiMove": "7g7f", "elapsedMs": 5, "clocks": clocks_json }),
            ),
            (
                GameEvent::ClockUpdated {
                    game_id: id(),
                    clocks,
                },
                json!({ "type": "clockUpdated", "gameId": "g", "clocks": clocks_json }),
            ),
            (
                GameEvent::Over {
                    game_id: id(),
                    result: result.clone(),
                    clocks,
                },
                json!({ "type": "over", "gameId": "g", "result": result_json, "clocks": clocks_json }),
            ),
        ];
        for (event, expected) in events {
            assert_eq!(event.is_terminal(), expected["type"] == "over");
            assert_eq!(to_value(event).expect("JSON"), expected);
        }

        let last_mover = Side::White;
        let phases = [
            (
                GamePhaseView::Thinking { side },
                json!({ "phase": "thinking", "side": "white" }),
            ),
            (
                GamePhaseView::AwaitingRuling {
                    last_mover,
                    usi_move: "7g7f".to_string(),
                },
                json!({ "phase": "awaitingRuling", "lastMover": "white", "usiMove": "7g7f" }),
            ),
            (
                GamePhaseView::Over { result },
                json!({ "phase": "over", "result": result_json }),
            ),
        ];
        for (phase, expected) in phases {
            assert_eq!(to_value(phase).expect("JSON"), expected);
        }
    }
}
