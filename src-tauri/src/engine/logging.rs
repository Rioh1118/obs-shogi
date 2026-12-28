//! ログに出力する文字列の整形と、出力の頻度の制限。整形の規則と、ログのファイルの上限の値を隠蔽する。

use std::time::{Duration, Instant};

use oxshogi_usi::GuiCommand;

/// イベントの発行の失敗を、ログに出力する間隔の下限。検討、対局、局面検索が共有する
pub const EMIT_WARN_INTERVAL: Duration = Duration::from_secs(5);

/// ログの1行に含める、コマンドの要約とエンジンの名前の文字数の上限
pub const MAX_SUMMARY_LEN: usize = 64;

/// ログのファイル1つの上限（バイト）。上限を超えると、それまでのログのファイルは削除される
/// （`src-tauri/src/lib.rs` の `RotationStrategy::KeepOne`）
pub const LOG_FILE_BUDGET: u128 = 200_000;

/// ログとエラーの文に含めてよい文字列を返す。制御文字（`char::is_control`）を U+FFFD に置き換えて、
/// `max` 文字を超える部分を削除して `…` を追加する。
///
/// U+2028、双方向の制御文字、BOM は置き換えない。戻り値は `{}` で出力する。`{:?}` で出力すると、
/// 置き換えなかった文字が `\u{…}` の形式になり、文字数の上限を超える。
pub fn shown(text: &str, max: usize) -> String {
    let mut rest = text.chars();
    let mut out: String = rest
        .by_ref()
        .take(max)
        .map(|c| if c.is_control() { '\u{fffd}' } else { c })
        .collect();
    if rest.next().is_some() {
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
        text = format!("{text}: {cause}");
        source = cause.source();
    }
    text
}

/// エンジンに送るコマンドの、ログに出力する要約を返す。局面、探索の引数、`setoption` の値は含まない。
pub fn cmd_summary(command: &GuiCommand) -> String {
    match command {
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

/// 同じ種類の行を、`interval` ごとに1回だけ出力するための状態
#[derive(Debug, Clone)]
pub struct LogThrottle {
    interval: Duration,
    last_allowed: Option<Instant>,
}

impl LogThrottle {
    /// 最初の `allow` が真を返す状態で作成する。
    pub fn new(interval: Duration) -> Self {
        Self {
            interval,
            last_allowed: None,
        }
    }

    /// 前に真を返してから `interval` が経過した場合に真を返して、次の間隔を開始する。
    pub fn allow(&mut self) -> bool {
        let open = self.is_open();
        if open {
            self.last_allowed = Some(Instant::now());
        }
        open
    }

    /// 次の `allow` が真を返すかどうかを返す。状態を変更しない。真を返す値は、削除して `new` で作成し直しても、
    /// 次の `allow` が真を返す。
    pub fn is_open(&self) -> bool {
        self.last_allowed
            .is_none_or(|last| last.elapsed() >= self.interval)
    }
}

/// ログの1行の長さの上限（バイト）。ログのファイルが、50行以上を保持できる長さである
#[cfg(test)]
pub const MAX_LINE_BYTES: usize = (LOG_FILE_BUDGET / 50) as usize;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shown_text_is_one_line_and_cut_by_characters() {
        assert_eq!(shown("将棋\nエンジン", 3), "将棋\u{fffd}…");
        assert_eq!(shown("将棋", 2), "将棋");
        assert_eq!(shown("a\r\0b", 9), "a\u{fffd}\u{fffd}b");
    }

    #[test]
    fn the_reason_of_the_os_is_kept_in_the_text() {
        #[derive(Debug, thiserror::Error)]
        #[error("cannot open")]
        struct Outer(#[source] std::io::Error);
        let error = Outer(std::io::Error::other("os error 13"));
        assert_eq!(with_cause(&error), "cannot open: os error 13");
    }

    #[test]
    fn a_command_summary_hides_the_position_and_bounds_the_name() {
        let sfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
        let position = format!("sfen {sfen}").parse().expect("position");
        assert!(!cmd_summary(&GuiCommand::Position(position)).contains("lnsgkgsnl"));

        let option = oxshogi_usi::SetOption::new("N".repeat(500), Some("secret".to_string()))
            .expect("setoption");
        let summary = cmd_summary(&GuiCommand::SetOption(option));
        assert!(
            summary.chars().count() < 100 && !summary.contains("secret"),
            "{summary}"
        );
    }

    #[test]
    fn a_throttle_opens_once_per_interval() {
        let mut throttle = LogThrottle::new(Duration::from_millis(20));
        assert!(throttle.is_open() && throttle.allow());
        assert!(!throttle.is_open() && !throttle.allow());
        std::thread::sleep(Duration::from_millis(25));
        assert!(throttle.allow());
    }
}
