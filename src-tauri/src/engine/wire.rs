//! フロントエンドと交換する JSON の形。`oxshogi_usi` の型と、フロントエンドが受け取る形の違いを隠蔽する。
//! 対局だけが使用する型は `game::types` にある。判定の処理は含まない。

use oxshogi_usi::{OptionDefinition, OptionKind};
use serde::{Deserialize, Serialize};

/// エンジンが `usi` に返した名前、作者、オプションの定義
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct EngineInfo {
    pub name: String,
    pub author: String,
    pub options: Vec<EngineOption>,
}

impl From<oxshogi_usi::EngineInfo> for EngineInfo {
    fn from(info: oxshogi_usi::EngineInfo) -> Self {
        Self {
            name: info.name,
            author: info.author,
            options: info.options.into_iter().map(EngineOption::from).collect(),
        }
    }
}

/// エンジンが `usi` に返した、1つのオプションの定義
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct EngineOption {
    pub name: String,
    pub option_type: EngineOptionType,
    /// 既定値の文字列。`default` がない定義と、読み取れない既定値では `None`
    pub default_value: Option<String>,
}

/// オプションの型と、型ごとの既定値、範囲、選択肢。`i32` の範囲を超える `Spin` の値は `None` になる
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub enum EngineOptionType {
    Check {
        default: Option<bool>,
    },
    Spin {
        default: Option<i32>,
        min: Option<i32>,
        max: Option<i32>,
    },
    Combo {
        default: Option<String>,
        vars: Vec<String>,
    },
    Button {
        default: Option<String>,
    },
    String {
        default: Option<String>,
    },
    Filename {
        default: Option<String>,
    },
}

impl From<OptionDefinition> for EngineOption {
    fn from(definition: OptionDefinition) -> Self {
        let spin = |n: Option<i64>| n.and_then(|n| i32::try_from(n).ok());
        let option_type = match definition.kind {
            OptionKind::Check { default } => EngineOptionType::Check { default },
            OptionKind::Spin { default, min, max } => EngineOptionType::Spin {
                default: spin(default),
                min: spin(min),
                max: spin(max),
            },
            OptionKind::Combo { default, vars } => EngineOptionType::Combo { default, vars },
            OptionKind::Button { default } => EngineOptionType::Button { default },
            OptionKind::String { default } => EngineOptionType::String { default },
            OptionKind::Filename { default } => EngineOptionType::Filename { default },
        };
        let default_value = match &option_type {
            EngineOptionType::Check { default } => default.map(|b| b.to_string()),
            EngineOptionType::Spin { default, .. } => default.map(|n| n.to_string()),
            EngineOptionType::Combo { default, .. }
            | EngineOptionType::Button { default }
            | EngineOptionType::String { default }
            | EngineOptionType::Filename { default } => default.clone(),
        };
        Self {
            name: definition.name,
            option_type,
            default_value,
        }
    }
}

/// `setoption` で送る1つの値。エンジンが返した定義は `EngineOption` である
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SetOptionValue {
    pub name: String,
    pub value: String,
}

/// 検討のプリセットで選択した定跡の絶対パスと、検討で使用するかどうか
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookChoice {
    pub path: String,
    pub use_in_analysis: bool,
}

/// 起動は成功したが、送らなかった値、または変更して送った値
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum StartWarning {
    /// エンジンが定義していない名前なので、送っていない
    NotDeclared { name: String },
    /// 評価関数、定跡、アプリが固定する値のオプションと名前が同じなので、利用者の値を送っていない
    OverriddenByBinding { name: String },
    /// 定義の範囲の外の値なので、`value` に変更して送った
    Clamped { name: String, value: String },
    /// 選択肢にない値なので、送っていない
    NotInVars { name: String, value: String },
    /// 評価関数を指定するオプションがないので、選択した評価関数を送っていない
    EvalNotSupported,
    /// 評価関数を指定するオプションがあるが、評価関数を選択していない。エンジンは既定の場所から読み込む
    EvalNotChosen { name: String },
    /// ファイルを指定するオプションに対して、フォルダを選択しているので、送っていない
    EvalNeedsFile { name: String },
    /// 定跡を指定するオプションがないので、選択した定跡を送っていない。定跡を使用しない設定を送れる場合は送った
    BookNotSupported,
    /// 選択肢に定跡のファイル名がなく、パスも送れないので、定跡を使用しない設定にした。`.ybb` のファイルの場合は、
    /// エンジンがパスを受け付けるかどうかを確認しない
    BookNameNotInVars { file: String },
    /// 定跡を使用しない設定にするオプションがない。エンジンが既定の定跡を使用する可能性がある
    BookCannotBeDisabled,
    /// パスを受け付けるかどうかの確認に、上限の時間まで応答がなかったので、定跡を使用しない設定にした
    BookPathCheckTimedOut { file: String },
    /// エンジンが、送った定跡を読み込めないことを返した。定跡を使用しないで動作している
    BookNotLoaded { file: String },
    /// エンジンが、送った定跡を読み込んだことを返さなかった。別の定跡を使用している可能性がある
    BookLoadUnconfirmed { file: String },
    /// 定義の型として読み取れない値なので、送っていない
    InvalidType { name: String, value: String },
}

/// 画面に入力欄を表示するための、1つのオプションの定義。プリセットのファイルに保存する形なので、
/// `EngineOption` とは別の型である
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct UsiOptionDef {
    pub name: String,
    #[serde(flatten)]
    pub kind: UsiOptionKind,
    /// 日本語の名前。プリセットのファイルには保存しない
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub label: Option<String>,
    /// 入力欄の分類。プリセットのファイルには保存しない
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub group: Option<OptionGroup>,
    /// 定跡を使用する起動で、利用者が値を指定していない場合に、アプリが送る値。プリセットのファイルには
    /// 保存しない
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sent_with_book: Option<String>,
}

/// オプションの入力欄の分類
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum OptionGroup {
    /// 定跡に関係する設定
    Book,
}

/// オプションの型と、型ごとの既定値、範囲、選択肢
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UsiOptionKind {
    Check {
        default: Option<bool>,
    },
    Spin {
        default: Option<i32>,
        min: Option<i32>,
        max: Option<i32>,
    },
    Combo {
        default: Option<String>,
        vars: Vec<String>,
    },
    String {
        default: Option<String>,
    },
    Filename {
        default: Option<String>,
    },
    /// 値がないオプション
    Button,
}

impl From<&EngineOption> for UsiOptionDef {
    fn from(option: &EngineOption) -> Self {
        let kind = match &option.option_type {
            EngineOptionType::Check { default } => UsiOptionKind::Check { default: *default },
            EngineOptionType::Spin { default, min, max } => UsiOptionKind::Spin {
                default: *default,
                min: *min,
                max: *max,
            },
            EngineOptionType::Combo { default, vars } => UsiOptionKind::Combo {
                default: default.clone(),
                vars: vars.clone(),
            },
            EngineOptionType::String { default } => UsiOptionKind::String {
                default: default.clone(),
            },
            EngineOptionType::Filename { default } => UsiOptionKind::Filename {
                default: default.clone(),
            },
            EngineOptionType::Button { .. } => UsiOptionKind::Button,
        };
        Self {
            name: option.name.clone(),
            kind,
            label: None,
            group: None,
            sent_with_book: None,
        }
    }
}

/// エンジンの情報を取得した結果。`token` と `engine_path` は、リクエストの値をそのまま返す
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct ProbeOutcome {
    pub token: u64,
    pub engine_path: String,
    pub name: String,
    pub author: String,
    pub definitions: Vec<UsiOptionDef>,
    /// アプリが値を決定するオプションの名前。利用者の値としては送らない
    pub reserved: Vec<String>,
}

/// 検討のエンジンの起動の成功
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct StartOutcome {
    pub info: EngineInfo,
    pub warnings: Vec<StartWarning>,
}

/// 起動の失敗の種類。画面の文はこの値から決定する
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum StartFailureKind {
    /// OS がプロセスを起動できなかった
    SpawnFailed,
    /// 利用者が開くことを、macOS で許可していない
    Quarantined,
    /// `usiok` を返さない、または `id name` を返さない
    NotUsi,
    /// `readyok` の前に、出力が終了した、または書き込めなくなった
    ExitedEarly,
    /// `ExitedEarly` のうち、エンジンが、評価関数の型が一致しないことを出力した場合
    EvalTypeMismatch,
    /// 期限または上限の時間を超えた
    TimedOut,
    /// 送る前の検査で拒否した値がある
    InvalidValue,
    /// 利用者の操作、または新しいリクエストが、起動を取り消した
    Cancelled,
    #[expect(
        dead_code,
        reason = "画面が表示の文を定義している種類で、Rust は返さない"
    )]
    Other,
}

/// 起動の失敗。画面の文は `kind` から決定する。`message` はログだけに使用する。`last_output` は、エンジンの状態の
/// 詳細に表示する。`message` と `last_output` は、長さを制限して、制御文字を置き換えてある
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct StartFailure {
    pub kind: StartFailureKind,
    pub message: String,
    /// エンジンの直前の出力
    pub last_output: Option<String>,
    /// エンジンが拒否した評価関数のファイルの型。`EvalTypeMismatch` で、ファイルから読み取れた場合だけ値がある
    pub eval_type: Option<String>,
}

/// 評価値。`value` の意味は `kind` によって異なる
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct Evaluation {
    pub value: i32,
    pub kind: EvaluationKind,
}

/// 評価値の種類。`lowerbound` と `upperbound` は区別しない
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub enum EvaluationKind {
    /// `score cp` の値。歩1枚の価値を100とする
    Centipawn,

    /// `score mate` の手数。負の値は、手番の側が詰まされることを示す。`Evaluation` の `value` と同じ値である
    MateInMoves(i32),

    /// 手数がない `score mate +`（真）または `score mate -`（偽）。`Evaluation` の `value` は 1 または -1 である
    MateUnknown(bool),
}

/// 1回の探索の結果。`candidates` は `rank` の昇順である
#[derive(Debug, Default, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct AnalysisResult {
    pub candidates: Vec<AnalysisCandidate>,

    /// `checkmate` の行の詰み手順。`score mate` の候補手は含まない
    #[ts(optional = nullable)]
    pub mate_sequence: Option<Vec<String>>,
}

/// 1つの候補手。各フィールドは、同じ `rank` の `info` の行が最後に返した値である
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct AnalysisCandidate {
    /// `multipv` の番号。`multipv` がない行は 1 になる
    pub rank: u32,

    #[ts(optional = nullable)]
    pub first_move: Option<String>,

    pub pv_line: Vec<String>,

    #[ts(optional = nullable)]
    pub evaluation: Option<Evaluation>,

    #[ts(optional = nullable)]
    pub depth: Option<u32>,

    #[ts(optional = nullable)]
    pub nodes: Option<u64>,

    #[ts(optional = nullable)]
    pub time_ms: Option<u64>,

    /// 定跡の指し手であるかどうか。`pv` がある最後の行が `nodes 0` であった場合に真になる
    #[serde(default)]
    #[ts(optional, as = "Option<bool>")]
    pub from_book: bool,
}

/// 検討の途中経過のイベント。前の検討のイベントが、次の検討を開始した後に届く場合があるので、受信側が
/// `session_id` を照合する
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisUpdate {
    pub session_id: String,
    pub result: AnalysisResult,
}

/// 詰み探索の結論
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MateConclusion {
    Mate {
        moves: Vec<String>,
    },
    /// 詰み探索に対応していないエンジンが、`score mate` の候補手を返した。王手の連続とは限らない。`moves` は `plies`
    /// より短い場合がある
    WinFound {
        plies: u32,
        moves: Vec<String>,
    },
    /// 不詰
    NoMate,
    /// エンジンが `checkmate timeout` を返した
    Timeout,
    /// 利用者の操作、または新しいリクエストが、探索を停止した
    Cancelled,
    /// エンジンが詰み探索に対応していない
    NotSupported,
    /// `checkmate` の行を読み取れない
    Unreadable,
    /// 探索中にエンジンが終了した
    EngineExited,
    /// `stop` に、上限の時間まで応答がなかった。エンジンは終了させた
    StopUnanswered,
}

/// 詰み探索の途中経過のイベント
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct MateSearchUpdate {
    pub session_id: String,
    pub result: AnalysisResult,
}

/// 詰み探索の完了のイベント。`result` は、最後に受信した候補手である
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct MateSearchFinished {
    pub session_id: String,
    pub conclusion: MateConclusion,
    pub result: AnalysisResult,
}

/// 詰み探索を開始できなかった理由
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MateStartFailure {
    /// 検討のエンジンが `stop` に `bestmove` を返していない
    AnalysisUnresponsive,
    /// 詰将棋エンジンを起動できなかった
    EngineFailed { failure: StartFailure },
    /// 開始する前に、別のリクエストが取り消した
    Superseded,
    /// その他の理由。`message` はログだけに使用する
    Refused { message: String },
}

/// 検討のエンジンが自分で終了したことのイベント。`request` は、そのプロセスを起動したリクエストの番号である。
/// 受信側は、最後のリクエストの番号と照合する
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct EngineExited {
    pub request: u64,
    pub last_output: Option<String>,
}

/// 検討のエンジンに指示が届かない理由
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum UnresponsiveReason {
    /// `stop` に、上限の時間まで `bestmove` を返さない
    NoAnswer,
    /// 標準入力を読み取らない
    Unwritable,
}

/// 検討のエンジンに指示が届かなくなったことのイベント。`request` の意味は `EngineExited` と同じである
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct EngineUnresponsive {
    pub request: u64,
    pub reason: UnresponsiveReason,
    pub last_output: Option<String>,
}

/// `stop` に遅れて `bestmove` が返ったことのイベント。`request` の意味は `EngineExited` と同じである
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct EngineAnswered {
    pub request: u64,
}

/// 検討の停止の結果
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum StopOutcome {
    Stopped,
    /// セッションは解放したが、`bestmove` が上限の時間まで返っていない
    Unanswered,
}

/// 検討の開始の拒否。JSON では、`reason` を2つの真偽値（`unreachable`、`noEngine`）で表す
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartRefusal {
    pub reason: StartRefusalReason,
    pub message: String,
}

/// 検討の開始を拒否した理由
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartRefusalReason {
    /// エンジンに書き込めなかった
    Unreachable,
    /// 検討のエンジンがない。フロントエンドは、この理由では通知を表示しない
    NoEngine,
    /// その他の理由。同じリクエストを送り直しても、同じ結果になる
    Refused,
}

impl StartRefusal {
    pub fn new(reason: StartRefusalReason, message: impl Into<String>) -> Self {
        Self {
            reason,
            message: message.into(),
        }
    }
}

impl Serialize for StartRefusal {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut wire = serializer.serialize_struct("StartRefusal", 3)?;
        wire.serialize_field(
            "unreachable",
            &(self.reason == StartRefusalReason::Unreachable),
        )?;
        wire.serialize_field("noEngine", &(self.reason == StartRefusalReason::NoEngine))?;
        wire.serialize_field("message", &self.message)?;
        wire.end()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, to_value};

    use super::*;

    fn declared(line: &str) -> EngineOption {
        EngineOption::from(line.parse::<OptionDefinition>().expect("option の行"))
    }

    fn definition(line: &str) -> serde_json::Value {
        to_value(UsiOptionDef::from(&declared(line))).expect("JSON")
    }

    #[test]
    fn a_number_out_of_range_is_omitted_and_the_rest_is_kept() {
        let nodes = "option name X type spin default 0 min 0 max 9223372036854775807";
        let option = declared(nodes);
        let EngineOptionType::Spin { default, min, max } = option.option_type else {
            panic!("spin ではない");
        };
        assert_eq!((default, min, max), (Some(0), Some(0), None));
        assert_eq!(option.default_value.as_deref(), Some("0"));
    }

    #[test]
    fn the_default_value_is_the_text_of_the_converted_default() {
        let default = |rest: &str| declared(&format!("option name X type {rest}")).default_value;
        assert_eq!(default("spin default 9223372036854775807"), None);
        assert_eq!(default("check default true").as_deref(), Some("true"));
        let combo = default("combo default b var a var b");
        assert_eq!(combo.as_deref(), Some("b"));
        assert_eq!(default("button"), None);
    }

    #[test]
    fn a_definition_keeps_its_json_form() {
        let cases = [
            (
                "spin default 1 min 0 max 8",
                json!({ "name": "X", "type": "spin", "default": 1, "min": 0, "max": 8 }),
            ),
            (
                "check default true",
                json!({ "name": "X", "type": "check", "default": true }),
            ),
            (
                "combo default a var a var b",
                json!({ "name": "X", "type": "combo", "default": "a", "vars": ["a", "b"] }),
            ),
            (
                "string default a",
                json!({ "name": "X", "type": "string", "default": "a" }),
            ),
            (
                "filename default a",
                json!({ "name": "X", "type": "filename", "default": "a" }),
            ),
            (
                "check",
                json!({ "name": "X", "type": "check", "default": null }),
            ),
            ("button", json!({ "name": "X", "type": "button" })),
        ];
        for (rest, expected) in cases {
            assert_eq!(
                definition(&format!("option name X type {rest}")),
                expected,
                "{rest}"
            );
        }
        let labeled = UsiOptionDef {
            label: Some("定跡".to_string()),
            group: Some(OptionGroup::Book),
            sent_with_book: Some("true".to_string()),
            ..UsiOptionDef::from(&declared("option name X type button"))
        };
        let expected = json!({
            "name": "X", "type": "button", "label": "定跡", "group": "book", "sentWithBook": "true",
        });
        assert_eq!(to_value(labeled).expect("JSON"), expected);
    }

    #[test]
    fn a_warning_keeps_its_json_form() {
        let (name, value, file) = (|| "N".to_string(), || "V".to_string(), || "F".to_string());
        let named = |kind: &str| json!({ "kind": kind, "name": "N" });
        let valued = |kind: &str| json!({ "kind": kind, "name": "N", "value": "V" });
        let filed = |kind: &str| json!({ "kind": kind, "file": "F" });
        use StartWarning as W;
        let cases = [
            (W::NotDeclared { name: name() }, named("notDeclared")),
            (
                W::OverriddenByBinding { name: name() },
                named("overriddenByBinding"),
            ),
            (
                W::Clamped {
                    name: name(),
                    value: value(),
                },
                valued("clamped"),
            ),
            (
                W::NotInVars {
                    name: name(),
                    value: value(),
                },
                valued("notInVars"),
            ),
            (W::EvalNotSupported, json!({ "kind": "evalNotSupported" })),
            (W::EvalNotChosen { name: name() }, named("evalNotChosen")),
            (W::EvalNeedsFile { name: name() }, named("evalNeedsFile")),
            (W::BookNotSupported, json!({ "kind": "bookNotSupported" })),
            (
                W::BookNameNotInVars { file: file() },
                filed("bookNameNotInVars"),
            ),
            (
                W::BookCannotBeDisabled,
                json!({ "kind": "bookCannotBeDisabled" }),
            ),
            (
                W::BookPathCheckTimedOut { file: file() },
                filed("bookPathCheckTimedOut"),
            ),
            (W::BookNotLoaded { file: file() }, filed("bookNotLoaded")),
            (
                W::BookLoadUnconfirmed { file: file() },
                filed("bookLoadUnconfirmed"),
            ),
            (
                W::InvalidType {
                    name: name(),
                    value: value(),
                },
                valued("invalidType"),
            ),
        ];
        for (warning, expected) in cases {
            assert_eq!(to_value(warning).expect("JSON"), expected);
        }
    }

    #[test]
    fn a_refusal_is_two_flags_and_a_message() {
        let cases = [
            (StartRefusalReason::Unreachable, true, false),
            (StartRefusalReason::NoEngine, false, true),
            (StartRefusalReason::Refused, false, false),
        ];
        for (reason, unreachable, no_engine) in cases {
            let refusal = to_value(StartRefusal::new(reason, "m")).expect("JSON");
            let expected = json!({
                "unreachable": unreachable, "noEngine": no_engine, "message": "m",
            });
            assert_eq!(refusal, expected);
        }
    }

    #[test]
    fn the_reasons_of_no_answer_keep_their_names() {
        let name = |reason: UnresponsiveReason| to_value(reason).expect("JSON");
        assert_eq!(name(UnresponsiveReason::NoAnswer), "noAnswer");
        assert_eq!(name(UnresponsiveReason::Unwritable), "unwritable");
    }
}
