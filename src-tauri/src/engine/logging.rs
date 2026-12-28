//! ログに出力する文字列の整形と、出力の頻度の制限。整形の規則と、ログのファイルの上限の値を隠蔽する。

use oxshogi_usi::GuiCommand;
use std::time::{Duration, Instant};

/// イベントの発行の失敗を、ログに出力する間隔の下限。検討、対局、局面検索が共有する
pub const EMIT_WARN_INTERVAL: Duration = Duration::from_secs(5);

/// ログとエラーの文に含めてよい文字列を返す。制御文字（`char::is_control`）を U+FFFD に置き換えて、
/// `max` 文字を超える部分を削除して `…` を追加する。
///
/// U+2028、双方向の制御文字、BOM は置き換えない。戻り値は `{}` で出力する。`{:?}` で出力すると、
/// 置き換えなかった文字が `\u{…}` の形式になり、文字数の上限を超える。
pub fn shown(text: &str, max: usize) -> String {
    let mut out: String = text
        .chars()
        .take(max)
        .map(|c| if c.is_control() { '\u{fffd}' } else { c })
        .collect();
    if text.chars().nth(max).is_some() {
        out.push('…');
    }
    out
}

/// エラーの文に、`source` の全部の文を `: ` で連結した文字列を返す。
///
/// 長さを制限しないで、制御文字も置き換えない。WebView またはエンジンが送った文字列を含むエラーの場合は、
/// 戻り値を `shown` に渡す。
pub fn with_cause(error: &dyn std::error::Error) -> String {
    let mut text = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        text.push_str(": ");
        text.push_str(&cause.to_string());
        source = cause.source();
    }
    text
}

/// ログの1行に含める、コマンドの要約とエンジンの名前の文字数の上限
pub const MAX_SUMMARY_LEN: usize = 64;

/// ログのファイル1つの上限（バイト）。上限を超えると、それまでのログのファイルは削除される
/// （`src-tauri/src/lib.rs` の `RotationStrategy::KeepOne`）
pub const LOG_FILE_BUDGET: u128 = 200_000;

/// 同じ種類の行を、`interval` ごとに1回だけ出力するための状態
#[derive(Debug, Clone)]
pub struct LogThrottle {
    interval: Duration,
    last: Instant,
}

impl LogThrottle {
    /// 最初の `allow` が真を返す状態で作成する。例外は、OS の起動から `interval` が経過していない場合で、
    /// `interval` が経過するまで `allow` は偽を返す。
    pub fn new(interval: Duration) -> Self {
        Self {
            interval,
            last: Instant::now()
                .checked_sub(interval)
                .unwrap_or_else(Instant::now),
        }
    }

    /// 前に真を返してから `interval` が経過した場合に真を返して、次の間隔を開始する。
    #[inline]
    pub fn allow(&mut self) -> bool {
        if self.last.elapsed() >= self.interval {
            self.last = Instant::now();
            true
        } else {
            false
        }
    }

    /// 次の `allow` が真を返すかどうかを返す。状態を変更しない。真を返す値は、削除して `new` で作成し直しても、
    /// 次の `allow` が真を返す。
    #[inline]
    pub fn is_open(&self) -> bool {
        self.last.elapsed() >= self.interval
    }
}

/// エンジンに送るコマンドの、ログに出力する要約を返す。局面、探索の引数、`setoption` の値は含まない。
pub fn cmd_summary(cmd: &GuiCommand) -> String {
    match cmd {
        GuiCommand::Position(_) => "Position(<redacted>)".to_string(),
        GuiCommand::Go(_) => "Go(...)".to_string(),
        GuiCommand::SetOption(option) => {
            format!("SetOption({})", shown(option.name(), MAX_SUMMARY_LEN))
        }
        GuiCommand::Usi => "Usi".to_string(),
        GuiCommand::IsReady => "IsReady".to_string(),
        GuiCommand::UsiNewGame => "UsiNewGame".to_string(),
        GuiCommand::Quit => "Quit".to_string(),
        GuiCommand::GameOver(kind) => format!("GameOver({kind:?})"),
        GuiCommand::PonderHit => "Ponderhit".to_string(),
        GuiCommand::Stop => "Stop".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shown_copy_is_bounded_and_readable() {
        assert_eq!(shown("7g7f", 8), "7g7f");
        assert!(!shown("a\nb", 8).contains('\n'), "改行を通している");

        let trimmed = shown("あいうえお", 3);
        assert!(
            trimmed.starts_with("あいう"),
            "文字の途中で割っている: {trimmed}"
        );
        assert!(trimmed.ends_with('…'), "切ったことが分からない: {trimmed}");
    }

    #[test]
    fn a_cause_survives_being_turned_into_text() {
        #[derive(Debug)]
        struct Wrapped(std::io::Error);
        impl std::fmt::Display for Wrapped {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                write!(f, "IO error occurred")
            }
        }
        impl std::error::Error for Wrapped {
            fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
                Some(&self.0)
            }
        }
        let error = Wrapped(std::io::Error::from_raw_os_error(13));
        let text = with_cause(&error);

        assert!(
            text.contains("os error") || text.contains("Permission denied"),
            "OS が言った理由が消えている: {text}"
        );
        assert!(
            text.len() > error.to_string().len(),
            "連鎖が付いていない: {text}"
        );
    }

    #[test]
    fn a_command_summary_hides_the_position_and_bounds_the_name() {
        let sfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
        let position = cmd_summary(&GuiCommand::Position(
            oxshogi_usi::UsiPosition::from_sfen(sfen, Vec::new()).expect("読める SFEN"),
        ));
        assert!(
            !position.contains("lnsgkgsnl"),
            "局面が載っている: {position}"
        );

        let name = "N".repeat(MAX_SUMMARY_LEN * 4);
        let summary = cmd_summary(&GuiCommand::SetOption(
            oxshogi_usi::SetOption::new(name, Some("1".to_string())).expect("書ける"),
        ));
        assert!(
            summary.chars().count() <= MAX_SUMMARY_LEN + "SetOption(…)".chars().count(),
            "名前を切っていない: {} 文字",
            summary.chars().count()
        );
    }
}
