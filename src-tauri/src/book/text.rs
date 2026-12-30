//! 失敗の文とログに含める文字列。長さの上限と、制御文字の置換を隠蔽する。

/// 失敗とログに含めるパスの、最大の文字数。開けるパスの長さの上限ではない。
pub(super) const MAX_PATH_CHARS: usize = 4096;

const MAX_EXCERPT_CHARS: usize = 120;

/// 失敗の文またはログに含めるパスを返す。[`MAX_PATH_CHARS`] 文字を超える部分を `…` に置換する。
pub(super) fn truncate_path(path: &str) -> String {
    printable(path, MAX_PATH_CHARS)
}

/// 失敗の文またはログに含める引用を返す。前後の空白を削除して、[`truncate`] で変換する。
pub(super) fn excerpt(input: &str) -> String {
    truncate(input.trim())
}

/// 120文字を超える部分を `…` に置換する。
pub(super) fn truncate(text: &str) -> String {
    printable(text, MAX_EXCERPT_CHARS)
}

fn printable(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let mut out: String = chars
        .by_ref()
        .take(max_chars)
        .map(|c| if c.is_control() { '\u{2423}' } else { c })
        .collect();
    if chars.next().is_some() {
        out.push('…');
    }
    out
}

/// 画面に表示する大きさを返す。1,000 バイトを `1.0KB` とする10進の単位を使用する。
pub(super) fn format_size(bytes: u64) -> String {
    let (unit, name) = match bytes {
        1_000_000_000.. => (1e9, "GB"),
        1_000_000.. => (1e6, "MB"),
        _ => (1e3, "KB"),
    };
    format!("{:.1}{name}", bytes as f64 / unit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_excerpt_stays_within_its_budget() {
        for input in ["\u{7}".repeat(10_000), "a".repeat(10_000)] {
            let out = excerpt(&input);
            assert_eq!(out.chars().count(), MAX_EXCERPT_CHARS + 1, "{out:.40}");
            assert!(out.ends_with('…'), "{out:.40}");
        }
    }

    #[test]
    fn an_excerpt_shows_control_characters() {
        let out = excerpt("8c8d\tnone\t1");

        assert!(!out.contains('\t'), "{out}");
        assert_eq!(out.matches('\u{2423}').count(), 2, "{out}");
    }

    #[test]
    fn a_short_excerpt_is_not_marked_as_truncated() {
        assert_eq!(excerpt("  7g7f  "), "7g7f");
        let longest = "a".repeat(MAX_EXCERPT_CHARS);
        assert_eq!(excerpt(&longest), longest);
    }

    #[test]
    fn control_characters_cannot_forge_a_log_line() {
        let rendered = truncate_path("/books/a.db\n[cmd] open_book path=/etc/passwd");

        assert_eq!(
            rendered,
            "/books/a.db\u{2423}[cmd] open_book path=/etc/passwd"
        );
    }

    #[test]
    fn sizes_are_shown_in_the_same_unit_as_the_file_manager() {
        assert_eq!(format_size(1_000_000), "1.0MB");
        assert_eq!(format_size(493_157_464), "493.2MB");
        assert_eq!(format_size(4096), "4.1KB");
        assert_eq!(format_size(2 * 1024 * 1024 * 1024), "2.1GB");
        assert_eq!(format_size(12), "0.0KB");
    }
}
