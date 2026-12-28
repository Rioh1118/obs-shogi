//! エンジンの各レイヤーが使用する型と、フロントエンドに送る JSON の形。`oxshogi_usi` の型と、フロントエンドが
//! 受け取る形の違いを隠蔽する。判定の処理は含まない。

use oxshogi_usi::{OptionDefinition, OptionKind};
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub use oxshogi_usi::EngineEnd;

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

/// `EngineError::Timeout` の文の先頭に記載する文字列。
///
/// フロントエンドは、文がこの文字列で開始する場合だけ、時間切れと判定する。先頭にない文は、時間切れでは
/// ないことを示すだけで、設定の誤りを示すものではない。
pub const TIMED_OUT: &str = "timed out";

/// `setoption` で送る1つの値。エンジンが返した定義は `EngineOption` である
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SetOptionValue {
    pub name: String,
    pub value: String,
}

/// 検討のプリセットで選択した定跡の絶対パスと、検討で使用するかどうか
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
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

/// 定跡を選択肢から指定するオプションが、選択肢にないパスを受け付けるかどうか。起動したプロセスで確認した
/// 結果である
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum BookPathSupport {
    /// 確認していない。受け付けない場合と同じ処理をする
    #[default]
    Unchecked,
    Accepts,
    Rejects,
    /// 確認の上限の時間まで応答がなかった。受け付けない場合と同じ処理をする
    NoAnswer,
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

/// フロントエンドに返す文を作成する。`EngineError::Timeout` は、`TIMED_OUT` で開始する文を、種類の文を付けないで
/// 返す。
pub fn engine_error_text(error: &EngineError) -> String {
    match error {
        EngineError::Timeout(why) => why.clone(),
        EngineError::NotInitialized(_)
        | EngineError::StartupFailed(_)
        | EngineError::CommunicationFailed(_)
        | EngineError::InvalidState(_)
        | EngineError::Cancelled(_) => error.to_string(),
    }
}

/// エンジンの起動と通信の失敗。`Display` は、種類の文の後に詳細を続ける
#[derive(Error, Debug)]
pub enum EngineError {
    #[error("Engine not initialized: {0}")]
    NotInitialized(String),
    #[error("Engine startup failed: {0}")]
    StartupFailed(FailureDetail<StartupReason>),
    #[error("Communication failed: {0}")]
    CommunicationFailed(FailureDetail<String>),
    /// 現在の状態、または値が条件を満たさないので、エンジンに送らなかった
    #[error("Invalid engine state: {0}")]
    InvalidState(String),
    /// 文は `TIMED_OUT` で開始する
    #[error("Operation timeout: {0}")]
    Timeout(String),
    /// アプリが、待っている処理を取り消した、またはプロセスを終了させた
    #[error("Cancelled: {0}")]
    Cancelled(String),
}

/// `StartupReason::NoUsiOk` の文の先頭
pub const NO_USIOK: &str = "the engine did not answer `usi` with `usiok`";

/// `StartupReason::NoIdName` の文
pub const NO_ID_NAME: &str = "the engine did not send `id name` before `usiok`";

pub const LAST_OUTPUT_PREFIX: &str = " (last output: ";

/// 失敗の理由と、エンジンの直前の出力。分類は `reason` だけで判定する
#[derive(Debug)]
pub struct FailureDetail<R> {
    pub reason: R,
    pub last_output: Option<String>,
}

impl<R: std::fmt::Display> std::fmt::Display for FailureDetail<R> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.reason)?;
        if let Some(output) = &self.last_output {
            write!(f, "{LAST_OUTPUT_PREFIX}{output})")?;
        }
        Ok(())
    }
}

impl<R> From<R> for FailureDetail<R> {
    fn from(reason: R) -> Self {
        Self {
            reason,
            last_output: None,
        }
    }
}

impl From<String> for FailureDetail<StartupReason> {
    fn from(text: String) -> Self {
        StartupReason::Other(text).into()
    }
}

impl From<&str> for FailureDetail<StartupReason> {
    fn from(text: &str) -> Self {
        text.to_string().into()
    }
}

impl From<&str> for FailureDetail<String> {
    fn from(text: &str) -> Self {
        text.to_string().into()
    }
}

/// `readyok` までの起動の失敗の理由
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupReason {
    /// `waited` の間に `usiok` が返らなかった。`waited` が `USI_OK_TIMEOUT` より短い場合は、USI エンジンではないと
    /// 判定できない
    NoUsiOk {
        waited: std::time::Duration,
    },
    /// `usiok` の前に `id name` が返らなかった
    NoIdName,
    Other(String),
}

impl std::fmt::Display for StartupReason {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoUsiOk { waited } => write!(
                f,
                "{NO_USIOK} in {waited:?}; the file may not be a USI engine"
            ),
            Self::NoIdName => f.write_str(NO_ID_NAME),
            Self::Other(text) => f.write_str(text),
        }
    }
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
    use super::*;

    fn declared(line: &str) -> EngineOption {
        EngineOption::from(line.parse::<OptionDefinition>().expect("option 行"))
    }

    #[test]
    fn a_number_beyond_i32_is_none_and_the_rest_is_kept() {
        let option =
            declared("option name NodesLimit type spin default 0 min 0 max 9223372036854775807");
        let EngineOptionType::Spin { default, min, max } = option.option_type else {
            panic!("spin として読めていない");
        };
        assert_eq!((default, min, max), (Some(0), Some(0), None));
        assert_eq!(option.default_value.as_deref(), Some("0"));
    }

    #[test]
    fn the_default_value_follows_the_converted_default() {
        assert_eq!(
            declared("option name X type spin default 9223372036854775807").default_value,
            None
        );
        assert_eq!(
            declared("option name X type check default true")
                .default_value
                .as_deref(),
            Some("true")
        );
        assert_eq!(
            declared("option name X type combo default b var a var b")
                .default_value
                .as_deref(),
            Some("b")
        );
        assert_eq!(declared("option name X type button").default_value, None);
    }

    #[test]
    fn a_start_refusal_goes_out_as_two_flags_and_a_message() {
        let wire =
            |reason| serde_json::to_value(StartRefusal::new(reason, "m")).expect("直列化できる");
        assert_eq!(
            wire(StartRefusalReason::Unreachable),
            serde_json::json!({ "unreachable": true, "noEngine": false, "message": "m" })
        );
        assert_eq!(
            wire(StartRefusalReason::NoEngine),
            serde_json::json!({ "unreachable": false, "noEngine": true, "message": "m" })
        );
        assert_eq!(
            wire(StartRefusalReason::Refused),
            serde_json::json!({ "unreachable": false, "noEngine": false, "message": "m" })
        );
    }

    #[test]
    fn a_timeout_keeps_the_marker_at_the_front() {
        let text = engine_error_text(&EngineError::Timeout(format!(
            "{TIMED_OUT} waiting for usiok"
        )));
        assert!(text.starts_with(TIMED_OUT), "目印が先頭に無い: {text}");

        let other = engine_error_text(&EngineError::StartupFailed(
            "engine_path must point to an existing file"
                .to_string()
                .into(),
        ));
        assert!(
            !other.starts_with(TIMED_OUT),
            "時間切れでない失敗が目印を名乗っている: {other}"
        );
    }

    #[test]
    fn a_failure_detail_reads_as_the_old_single_string() {
        let text = |error: EngineError| engine_error_text(&error);
        assert_eq!(
            text(EngineError::StartupFailed(
                StartupReason::NoUsiOk {
                    waited: std::time::Duration::from_secs(30)
                }
                .into()
            )),
            format!("Engine startup failed: {NO_USIOK} in 30s; the file may not be a USI engine")
        );
        assert_eq!(
            text(EngineError::StartupFailed(FailureDetail {
                reason: StartupReason::NoIdName,
                last_output: Some("stderr: boom".to_string()),
            })),
            format!("Engine startup failed: {NO_ID_NAME} (last output: stderr: boom)")
        );
        assert_eq!(
            text(EngineError::StartupFailed(
                "Failed to spawn engine: denied".into()
            )),
            "Engine startup failed: Failed to spawn engine: denied"
        );
        assert_eq!(
            text(EngineError::CommunicationFailed(FailureDetail {
                reason: "engine exited before it became ready".to_string(),
                last_output: Some("info string bye".to_string()),
            })),
            "Communication failed: engine exited before it became ready (last output: info string bye)"
        );
    }

    #[test]
    fn unresponsive_reasons_are_spelled_for_the_wire() {
        assert_eq!(
            serde_json::to_value(UnresponsiveReason::NoAnswer).expect("書ける"),
            "noAnswer"
        );
        assert_eq!(
            serde_json::to_value(UnresponsiveReason::Unwritable).expect("書ける"),
            "unwritable"
        );
    }
}
