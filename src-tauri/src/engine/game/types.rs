//! 対局の Tauri コマンドとイベントで、フロントエンドと交換する型。USI の手順の用語を、フロントエンドから隠蔽する。

use serde::{Deserialize, Serialize};

use crate::engine::types::{AnalysisResult, BookChoice};

/// 対局の識別子。値は、フロントエンドから受け取る場合は検査していない。
///
/// `Display` は、制御文字を置き換えて、長さを制限する。
// TODO(#379): `EngineId` も、文字列の別名ではなく newtype にする。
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

const MAX_ID_BYTES: usize = 48;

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

#[cfg(test)]
pub fn worst_game_id() -> GameId {
    GameId::new("\n".repeat(MAX_ID_BYTES))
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

    /// SFEN の手番のフィールド（`b` または `w`）を変換する。その他の値の場合は `None` を返す。
    pub fn from_sfen_token(token: &str) -> Option<Side> {
        match token {
            "b" => Some(Side::Black),
            "w" => Some(Side::White),
            _ => None,
        }
    }
}

pub(super) const SIDES: [Side; 2] = [Side::Black, Side::White];

pub use crate::engine::types::SetOptionValue;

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

/// `TimeLimit` の1つの項目の上限
pub const MAX_TIME_MS: u64 = 24 * 60 * 60 * 1000;

impl TimeLimit {
    /// 1つの対局者の設定を検査する。
    ///
    /// # エラー
    ///
    /// 秒読みと加算の両方を指定した場合、全部の項目が0の場合、`MAX_TIME_MS` を超える項目がある場合に返す。
    pub fn validate(&self) -> Result<(), String> {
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
    pub(super) fn spec(&self, side: Side) -> &PlayerSpec {
        match side {
            Side::Black => &self.black,
            Side::White => &self.white,
        }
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
    /// ログに使用する、イベントの種類の名前を返す。
    pub fn kind(&self) -> &'static str {
        match self {
            GameEvent::TurnChanged { .. } => "turnChanged",
            GameEvent::SearchInfo { .. } => "searchInfo",
            GameEvent::MoveDecided { .. } => "moveDecided",
            GameEvent::ClockUpdated { .. } => "clockUpdated",
            GameEvent::Over { .. } => "over",
        }
    }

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_id_in_text_is_bounded_and_has_no_control_characters() {
        let cap = MAX_ID_BYTES + '…'.len_utf8();

        for long in [GameId::new("x".repeat(10_000)), worst_game_id()] {
            let shown = long.to_string();
            assert!(
                shown.len() <= cap,
                "長い ID を切り詰めていない: {} バイト（上限 {cap}）",
                shown.len()
            );
        }

        let filled = MAX_ID_BYTES / '\u{fffd}'.len_utf8() * '\u{fffd}'.len_utf8();
        assert_eq!(
            worst_game_id().to_string().len(),
            filled + '…'.len_utf8(),
            "最悪の ID が埋まり切っていない。制御文字が置換文字へ広がる形を選び直すこと"
        );

        let sneaky = GameId::new("a\nERROR fake line".to_string());
        let shown = sneaky.to_string();
        assert!(!shown.contains('\n'), "改行をそのまま通している: {shown:?}");

        let real = GameId::new(uuid::Uuid::new_v4().to_string());
        assert_eq!(real.to_string(), real.0);
    }

    #[test]
    fn the_wire_shape_is_camel_case_all_the_way_down() {
        let settings = GameSettings {
            black: PlayerSpec::Human {
                name: "me".to_string(),
            },
            white: PlayerSpec::Engine {
                name: "engine".to_string(),
                engine_path: "/path".to_string(),
                work_dir: None,
                options: Vec::new(),
                ponder: true,
                eval_path: None,
                book: None,
            },
            black_time: TimeLimit {
                main_ms: 1,
                byoyomi_ms: 0,
                increment_ms: 0,
            },
            white_time: TimeLimit {
                main_ms: 1,
                byoyomi_ms: 0,
                increment_ms: 0,
            },
            start_sfen: "sfen b - 1".to_string(),
            initial_moves: Vec::new(),
            enforce_engine_timeout: false,
        };
        let json = serde_json::to_string(&settings).unwrap();
        assert!(json.contains(r#""kind":"engine""#), "{json}");
        assert!(json.contains(r#""enginePath":"/path""#), "{json}");
        assert!(json.contains(r#""workDir":null"#), "{json}");
        assert!(json.contains(r#""blackTime""#), "{json}");
        assert!(json.contains(r#""enforceEngineTimeout""#), "{json}");
        assert!(!json.contains('_'), "snake_case が残っている: {json}");

        let event = GameEvent::MoveDecided {
            game_id: GameId::new("g".to_string()),
            side: Side::Black,
            usi_move: "7g7f".to_string(),
            elapsed_ms: 5,
            clocks: ClocksView {
                black: ClockView {
                    main_ms: 1,
                    byoyomi_ms: 0,
                },
                white: ClockView {
                    main_ms: 1,
                    byoyomi_ms: 0,
                },
                running: Some(RunningClock {
                    side: Side::Black,
                    main_zero_at: 1_700_000_000_000,
                    byoyomi_zero_at: 1_700_000_000_000,
                }),
            },
        };
        let json = serde_json::to_string(&event).unwrap();
        assert!(json.contains(r#""type":"moveDecided""#), "{json}");
        assert!(json.contains(r#""gameId":"g""#), "{json}");
        assert!(json.contains(r#""usiMove":"7g7f""#), "{json}");
        assert!(json.contains(r#""elapsedMs":5"#), "{json}");
        assert!(json.contains(r#""byoyomiMs""#), "{json}");
        assert!(json.contains(r#""mainZeroAt""#), "{json}");
        assert!(json.contains(r#""byoyomiZeroAt""#), "{json}");
        assert!(!json.contains('_'), "snake_case が残っている: {json}");

        let phase = GamePhaseView::AwaitingRuling {
            last_mover: Side::White,
            usi_move: "7g7f".to_string(),
        };
        let json = serde_json::to_string(&phase).unwrap();
        assert!(json.contains(r#""phase":"awaitingRuling""#), "{json}");
        assert!(json.contains(r#""lastMover":"white""#), "{json}");
        assert!(!json.contains('_'), "snake_case が残っている: {json}");

        let result = GameResult {
            winner: Some(Side::Black),
            reason: GameOverReason::DeclareWin,
            detail: None,
        };
        let json = serde_json::to_string(&result).unwrap();
        assert_eq!(
            json,
            r#"{"winner":"black","reason":"declareWin","detail":null}"#
        );
    }

    fn sample_of_every_event() -> Vec<GameEvent> {
        let clocks = ClocksView {
            black: ClockView {
                main_ms: 1,
                byoyomi_ms: 0,
            },
            white: ClockView {
                main_ms: 1,
                byoyomi_ms: 0,
            },
            running: None,
        };
        vec![
            GameEvent::TurnChanged {
                game_id: GameId::new("g".to_string()),
                side: Side::Black,
                clocks,
            },
            GameEvent::SearchInfo {
                game_id: GameId::new("g".to_string()),
                side: Side::Black,
                result: AnalysisResult::default(),
            },
            GameEvent::MoveDecided {
                game_id: GameId::new("g".to_string()),
                side: Side::Black,
                usi_move: "7g7f".to_string(),
                elapsed_ms: 1,
                clocks,
            },
            GameEvent::ClockUpdated {
                game_id: GameId::new("g".to_string()),
                clocks,
            },
            GameEvent::Over {
                game_id: GameId::new("g".to_string()),
                result: GameResult {
                    winner: None,
                    reason: GameOverReason::Aborted,
                    detail: None,
                },
                clocks,
            },
        ]
    }

    fn variants_of(declaration: &str) -> Vec<&'static str> {
        let source: &'static str = include_str!("types.rs");
        let body = source
            .split_once(declaration)
            .unwrap_or_else(|| panic!("{declaration} が見つからない"))
            .1;
        body.lines()
            .take_while(|line| *line != "}")
            .map(|line| line.trim().split([' ', '{', ',']).next().unwrap_or(""))
            .filter(|token| token.starts_with(char::is_uppercase))
            .collect()
    }

    fn wire_name(variant: &str) -> String {
        let mut chars = variant.chars();
        match chars.next() {
            Some(first) => first.to_lowercase().collect::<String>() + chars.as_str(),
            None => String::new(),
        }
    }

    #[test]
    fn every_event_is_classified() {
        let declared = variants_of("pub enum GameEvent {");
        assert!(!declared.is_empty(), "宣言を1つも拾えていない");

        let samples = sample_of_every_event();
        let covered: Vec<&str> = samples.iter().map(|e| e.kind()).collect();
        for name in &declared {
            assert!(
                covered.contains(&wire_name(name).as_str()),
                "{name} の見本が無い。分類（is_terminal）も見られていない"
            );
        }
        assert_eq!(declared.len(), samples.len(), "見本が余っている");

        let terminal: Vec<&str> = samples
            .iter()
            .filter(|e| e.is_terminal())
            .map(|e| e.kind())
            .collect();
        assert_eq!(terminal, vec!["over"], "終局として扱う出来事が変わっている");
    }

    #[test]
    fn settings_parse_with_every_optional_field_omitted() {
        let json = r#"{
            "black": { "kind": "human", "name": "me" },
            "white": { "kind": "engine", "name": "e", "enginePath": "/p" },
            "blackTime": { "mainMs": 600000, "byoyomiMs": 0, "incrementMs": 0 },
            "whiteTime": { "mainMs": 600000, "byoyomiMs": 0, "incrementMs": 0 },
            "startSfen": "sfen b - 1"
        }"#;
        let settings: GameSettings = serde_json::from_str(json).unwrap();
        assert!(settings.initial_moves.is_empty());
        assert!(!settings.enforce_engine_timeout);
        match settings.white {
            PlayerSpec::Engine {
                ponder, work_dir, ..
            } => {
                assert!(!ponder);
                assert_eq!(work_dir, None);
            }
            _ => panic!("engine として読めていない"),
        }
    }

    #[test]
    fn engine_options_keep_the_order_the_app_put_them_in() {
        let json = r#"{
            "black": { "kind": "human", "name": "me" },
            "white": {
                "kind": "engine", "name": "e", "enginePath": "/p",
                "options": [
                    { "name": "EvalDir", "value": "/eval" },
                    { "name": "EvalFile", "value": "nn.bin" },
                    { "name": "Threads", "value": "4" }
                ]
            },
            "blackTime": { "mainMs": 600000, "byoyomiMs": 0, "incrementMs": 0 },
            "whiteTime": { "mainMs": 600000, "byoyomiMs": 0, "incrementMs": 0 },
            "startSfen": "sfen b - 1"
        }"#;
        let settings: GameSettings = serde_json::from_str(json).unwrap();

        let PlayerSpec::Engine { options, .. } = &settings.white else {
            panic!("engine として読めていない");
        };
        let names: Vec<&str> = options.iter().map(|o| o.name.as_str()).collect();
        assert_eq!(names, ["EvalDir", "EvalFile", "Threads"]);

        let back = serde_json::to_string(&settings).unwrap();
        let round: GameSettings = serde_json::from_str(&back).unwrap();
        let PlayerSpec::Engine { options, .. } = &round.white else {
            panic!("engine として読めていない");
        };
        let names: Vec<&str> = options.iter().map(|o| o.name.as_str()).collect();
        assert_eq!(names, ["EvalDir", "EvalFile", "Threads"]);
    }
}
