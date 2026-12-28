//! エンジンの起動と通信の失敗の種類と、失敗を表す文。フロントエンドとログが使用する文の形式を隠蔽する。

use std::fmt;
use std::time::{Duration, Instant};

use thiserror::Error;

/// `EngineError::Timeout` の文の先頭に記載する文字列。
///
/// フロントエンドは、文がこの文字列で開始する場合だけ、時間切れと判定する。先頭にない文は、時間切れでは
/// ないことを示すだけで、設定の誤りを示すものではない。
pub const TIMED_OUT: &str = "timed out";

/// `StartupReason::NoUsiOk` の文の先頭
pub const NO_USIOK: &str = "the engine did not answer `usi` with `usiok`";

/// エンジンの起動と通信の失敗。`Display` は、種類の文の後に詳細を続ける
#[derive(Debug, Error)]
pub enum EngineError {
    /// `readyok` までに、プロセスを起動できなかった、またはエンジンではないことが分かった
    #[error("Engine startup failed: {0}")]
    StartupFailed(FailureDetail<StartupReason>),
    /// エンジンの出力が終了した、またはエンジンに書き込めない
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

impl EngineError {
    /// 理由の文から `StartupFailed` を作成する。
    pub fn startup(reason: impl Into<String>) -> Self {
        Self::StartupFailed(StartupReason::Other(reason.into()).into())
    }

    /// 直前の出力がない `CommunicationFailed` を作成する。
    pub fn communication(reason: impl Into<String>) -> Self {
        Self::CommunicationFailed(reason.into().into())
    }

    /// フロントエンドに返す文を返す。`Timeout` は、種類の文を付けないで、`TIMED_OUT` で開始する文を返す。
    pub fn to_text(&self) -> String {
        match self {
            Self::Timeout(why) => why.clone(),
            Self::StartupFailed(_)
            | Self::CommunicationFailed(_)
            | Self::InvalidState(_)
            | Self::Cancelled(_) => self.to_string(),
        }
    }

    /// エンジンの直前の出力を加えることができる種類であるかどうかを返す。
    pub fn has_output(&self) -> bool {
        matches!(self, Self::StartupFailed(_) | Self::CommunicationFailed(_))
    }

    /// エンジンの直前の出力を加える。加えることができない種類の場合は、変更しない。
    pub fn with_last_output(mut self, output: Option<String>) -> Self {
        match &mut self {
            Self::StartupFailed(detail) => detail.last_output = output,
            Self::CommunicationFailed(detail) => detail.last_output = output,
            Self::InvalidState(_) | Self::Timeout(_) | Self::Cancelled(_) => {}
        }
        self
    }

    /// エンジンの直前の出力を返す。
    pub fn last_output(&self) -> Option<&str> {
        match self {
            Self::StartupFailed(detail) => detail.last_output.as_deref(),
            Self::CommunicationFailed(detail) => detail.last_output.as_deref(),
            Self::InvalidState(_) | Self::Timeout(_) | Self::Cancelled(_) => None,
        }
    }
}

/// 期限までの残りの時間を返す。
///
/// # エラー
///
/// 期限を過ぎている場合に `EngineError::Timeout` を返す。`what` は、期限の前に完了しなかった処理の名前で、
/// エラーの文に含める。
pub fn remaining(deadline: Instant, what: &str) -> Result<Duration, EngineError> {
    let left = deadline.saturating_duration_since(Instant::now());
    if left.is_zero() {
        return Err(EngineError::Timeout(format!("{TIMED_OUT} before {what}")));
    }
    Ok(left)
}

/// 失敗の理由と、エンジンの直前の出力。分類は `reason` だけで判定する
#[derive(Debug)]
pub struct FailureDetail<R> {
    pub reason: R,
    pub last_output: Option<String>,
}

impl<R: fmt::Display> fmt::Display for FailureDetail<R> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.reason)?;
        match &self.last_output {
            Some(output) => write!(f, " (last output: {output})"),
            None => Ok(()),
        }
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

/// `readyok` までの起動の失敗の理由
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupReason {
    /// `waited` の間に `usiok` が返らなかった。`waited` が `USI_OK_TIMEOUT` より短い場合は、USI エンジンではないと
    /// 判定できない
    NoUsiOk {
        waited: Duration,
    },
    /// `usiok` の前に `id name` が返らなかった
    NoIdName,
    Other(String),
}

impl fmt::Display for StartupReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoUsiOk { waited } => write!(
                f,
                "{NO_USIOK} in {waited:?}; the file may not be a USI engine"
            ),
            Self::NoIdName => f.write_str("the engine did not send `id name` before `usiok`"),
            Self::Other(text) => f.write_str(text),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_timeout_text_starts_with_the_marker() {
        let timeout = EngineError::Timeout(format!("{TIMED_OUT} before readyok"));
        assert_eq!(timeout.to_text(), "timed out before readyok");
        for other in [
            EngineError::startup("timed out"),
            EngineError::communication("timed out"),
            EngineError::InvalidState("timed out".into()),
            EngineError::Cancelled("timed out".into()),
        ] {
            assert!(!other.to_text().starts_with("timed out"), "{other}");
        }
    }

    #[test]
    fn a_failure_text_ends_with_the_last_output() {
        let with_output = EngineError::CommunicationFailed(FailureDetail {
            reason: "gone".to_string(),
            last_output: Some("stderr: failed to load nn.bin (code 2)".to_string()),
        });
        assert_eq!(
            with_output.to_text(),
            "Communication failed: gone (last output: stderr: failed to load nn.bin (code 2))"
        );
        assert_eq!(
            EngineError::startup("no such file").to_text(),
            "Engine startup failed: no such file"
        );
    }
}
