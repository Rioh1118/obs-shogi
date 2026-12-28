//! 局面検索が画面に表示する文の作成。文の長さの制限と、空白に置き換える文字の判定を隠蔽する。
//!
//! `EVT_INDEX_WARN`、`EVT_SEARCH_ERROR`、Tauri コマンドのエラーは `ScreenMessage` を使用するので、
//! このモジュールを経由しない文を画面に渡せない。

use serde::Serialize;

/// `for_screen` が返す文の最大の文字数。省略記号と `ScreenMessage::followed_by` が追加する文は含まない。
pub(crate) const SCREEN_MESSAGE_LIMIT: usize = 300;

/// `e` の `Display` の出力を、画面に表示する文に変換する。
///
/// `SCREEN_MESSAGE_LIMIT` 文字を超えた部分を削除して、末尾に省略記号を1文字追加する。
/// 改行を除く制御文字、双方向の制御文字、行と段落の区切り文字、BOM は、空白に置き換える。
///
/// `ScreenMessage` を渡さない。`ScreenMessage::followed_by` で追加した文も、制限の対象になって削除される。
pub(crate) fn for_screen(e: &dyn std::fmt::Display) -> ScreenMessage {
    use std::fmt::Write as _;
    let mut sink = ScreenMessageSink::default();
    let _ = write!(sink, "{e}");
    ScreenMessage(sink.finish())
}

/// 画面に表示できる文。作成できるのは `for_screen` だけである。
///
/// `Deserialize` を実装しない。実装すると、`for_screen` を経由しないで作成できる。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(transparent)]
pub struct ScreenMessage(String);

impl ScreenMessage {
    /// 文の末尾に `tail` を追加した文を返す。
    ///
    /// `tail` の長さは `SCREEN_MESSAGE_LIMIT` の対象にならないので、元の文が長い場合も、`tail` の全体が残る。
    pub(crate) fn followed_by(mut self, tail: &'static str) -> Self {
        self.0.push_str(tail);
        self
    }
}

impl std::fmt::Display for ScreenMessage {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

#[derive(Default)]
struct ScreenMessageSink {
    out: String,
    taken: usize,
    truncated: bool,
}

impl ScreenMessageSink {
    fn finish(mut self) -> String {
        if self.truncated {
            self.out.push('…');
        }
        self.out
    }
}

impl std::fmt::Write for ScreenMessageSink {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        for c in s.chars() {
            if self.taken >= SCREEN_MESSAGE_LIMIT {
                self.truncated = true;
                return Err(std::fmt::Error);
            }
            self.out.push(if c == '\n' || shows_as_written(c) {
                c
            } else {
                ' '
            });
            self.taken += 1;
        }
        Ok(())
    }
}

/// 画面に表示するパスを返す。`for_screen` が置き換える文字と改行を、空白に置き換える。長さは制限しない。
///
/// 戻り値は表示だけに使用する。元のパスと一致しない場合があるので、ファイルを開くために使用しない。
pub(crate) fn path_for_screen(path: impl Into<String>) -> String {
    path.into()
        .chars()
        .map(|c| if shows_as_written(c) { c } else { ' ' })
        .collect()
}

fn shows_as_written(c: char) -> bool {
    !c.is_control()
        && !matches!(
            c,
            '\u{061C}'
                | '\u{200E}'
                | '\u{200F}'
                | '\u{202A}'..='\u{202E}'
                | '\u{2066}'..='\u{2069}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{FEFF}'
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fmt::Write as _;

    #[test]
    fn the_message_sink_stops_exactly_at_the_limit() {
        let mut sink = ScreenMessageSink::default();
        write!(sink, "{}", "あ".repeat(SCREEN_MESSAGE_LIMIT)).expect("上限ちょうどで止められた");
        let out = sink.finish();
        assert_eq!(out.chars().count(), SCREEN_MESSAGE_LIMIT);
        assert!(!out.ends_with('…'), "上限ちょうどで省略している");

        let mut sink = ScreenMessageSink::default();
        let _ = write!(sink, "{}", "あ".repeat(SCREEN_MESSAGE_LIMIT + 1));
        let out = sink.finish();
        assert_eq!(out.chars().count(), SCREEN_MESSAGE_LIMIT + 1);
        assert!(out.ends_with('…'), "省略記号が無い");

        let mut sink = ScreenMessageSink::default();
        for _ in 0..10 {
            let _ = write!(sink, "{}", "い".repeat(SCREEN_MESSAGE_LIMIT));
        }
        assert_eq!(sink.finish().chars().count(), SCREEN_MESSAGE_LIMIT + 1);

        let mut sink = ScreenMessageSink::default();
        write!(sink, "a\0b\x1bc\nd").expect("書けること");
        assert_eq!(sink.finish(), "a b c\nd");
    }

    #[test]
    fn bidi_controls_and_separators_become_spaces() {
        for c in [
            '\u{061C}', '\u{200E}', '\u{200F}', '\u{202A}', '\u{202B}', '\u{202C}', '\u{202D}',
            '\u{202E}', '\u{2066}', '\u{2067}', '\u{2068}', '\u{2069}', '\u{2028}', '\u{2029}',
            '\u{FEFF}',
        ] {
            let out = for_screen(&format!("a{c}b"));
            assert_eq!(out.to_string(), "a b", "U+{:04X} が残っている", c as u32);
        }
        assert_eq!(path_for_screen("/kifu/a\u{202E}b\n.kif"), "/kifu/a b .kif");
        assert_eq!(
            for_screen(&"読めない行:\n▲７六歩").to_string(),
            "読めない行:\n▲７六歩"
        );
    }
}
