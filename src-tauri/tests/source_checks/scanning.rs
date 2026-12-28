//! ソースコードを文字列として検査するテストが使用する、字句解析の関数。
//!
//! 文字列リテラル、文字リテラル、コメントの中の括弧とキーワードを、コードと区別する方法を隠蔽する。
//! 戻り値が `None` の関数は、対象が見つからないか、括弧が対応していないことを示す。

use std::path::Path;

/// `rest` の先頭が文字列リテラル、文字リテラル、コメントのどれかである場合に、その長さをバイト数で返す。
///
/// 閉じていないリテラルと、ライフタイム（`'a`）の場合は `None` を返す。
pub fn skip_literal_or_comment(rest: &str) -> Option<usize> {
    if let Some(body) = rest.strip_prefix("//") {
        let len = body.find('\n').map_or(body.len(), |at| at + 1);
        return Some(2 + len);
    }
    if rest.starts_with("/*") {
        // Rust のブロックコメントは、入れ子にできる。
        let mut depth = 0usize;
        let mut at = 0;
        while at < rest.len() {
            if rest[at..].starts_with("/*") {
                depth += 1;
                at += 2;
                continue;
            }
            if rest[at..].starts_with("*/") {
                depth -= 1;
                at += 2;
                if depth == 0 {
                    return Some(at);
                }
                continue;
            }
            at += rest[at..]
                .chars()
                .next()
                .expect("残りがあれば1文字は取れる")
                .len_utf8();
        }
        return Some(rest.len());
    }

    let (marker, body) = ["br", "r", "b", ""]
        .into_iter()
        .find_map(|p| rest.strip_prefix(p).map(|body| (p, body)))
        .expect("空文字列は必ず剥がせる");
    let prefix = marker.len();

    let is_raw = marker.contains('r');
    if is_raw && (body.starts_with('#') || body.starts_with('"')) {
        return raw_string(body).map(|len| prefix + len);
    }
    if let Some(inner) = body.strip_prefix('"') {
        return quoted(inner, '"').map(|len| prefix + 1 + len);
    }
    if let Some(inner) = body.strip_prefix('\'') {
        return char_literal(inner).map(|len| prefix + 1 + len);
    }
    None
}

fn raw_string(body: &str) -> Option<usize> {
    let hashes = body.chars().take_while(|c| *c == '#').count();
    let inner = body[hashes..].strip_prefix('"')?;
    let closing = format!("\"{}", "#".repeat(hashes));
    let at = inner.find(&closing)?;
    Some(hashes + 1 + at + closing.len())
}

fn quoted(inner: &str, quote: char) -> Option<usize> {
    let mut escaped = false;
    for (at, ch) in inner.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match ch {
            '\\' => escaped = true,
            c if c == quote => return Some(at + c.len_utf8()),
            _ => {}
        }
    }
    None
}

fn char_literal(inner: &str) -> Option<usize> {
    if inner.starts_with('\\') {
        return quoted(inner, '\'');
    }
    let mut chars = inner.chars();
    let first = chars.next()?;
    if chars.next() == Some('\'') {
        return Some(first.len_utf8() + 1);
    }
    None
}

/// コメントを空白に置き換える。行の数とバイト数は変わらない。
pub fn blank_out_comments(source: &str) -> String {
    blank_out(source, true, false)
}

/// コメント、文字列リテラル、文字リテラルを空白に置き換える。行の数とバイト数は変わらない。
pub fn blank_out_noncode(source: &str) -> String {
    blank_out(source, true, true)
}

/// 文字列リテラルと文字リテラルだけを空白に置き換える。行の数とバイト数は変わらない。
pub fn blank_out_strings(source: &str) -> String {
    blank_out(source, false, true)
}

fn blank_out(source: &str, comments_too: bool, literals_too: bool) -> String {
    let mut out = String::with_capacity(source.len());
    let mut at = 0;

    while at < source.len() {
        let rest = &source[at..];
        let is_comment = rest.starts_with("//") || rest.starts_with("/*");
        if let Some(len) = skip_literal_or_comment(rest) {
            let blank = if is_comment {
                comments_too
            } else {
                literals_too
            };
            if blank {
                for ch in rest[..len].chars() {
                    if ch == '\n' {
                        out.push('\n');
                    } else {
                        out.push_str(&" ".repeat(ch.len_utf8()));
                    }
                }
            } else {
                out.push_str(&rest[..len]);
            }
            at += len;
            continue;
        }
        let ch = rest.chars().next().expect("残りがあれば1文字は取れる");
        out.push(ch);
        at += ch.len_utf8();
    }
    out
}

/// `#[cfg(test)]` を付けた項目を削除する。行の数は変わらない。`path` は、パニックの文に使用する。
///
/// # パニック
///
/// 項目の終了の位置を判定できない場合にパニックを発生させる。
pub fn strip_test_modules(source: &str, path: &Path) -> String {
    let mut out = String::new();
    let mut rest = source;

    while let Some(at) = find_in_code(rest, "#[cfg(test)]") {
        out.push_str(&rest[..at]);
        let after = &rest[at..];

        let end = item_end(after).unwrap_or_else(|| {
            panic!(
                "{}: `#[cfg(test)]` の item の終わりを見つけられない。\
                 走査が壊れている（括弧の数え違い）",
                path.display()
            )
        });
        out.push_str(&"\n".repeat(after[..end].matches('\n').count()));
        rest = &after[end..];
    }

    out.push_str(rest);
    out
}

/// `strip_test_modules` を適用した後に、コメントを空白に置き換える。
pub fn production_code_of(source: &str, path: &Path) -> String {
    blank_out_comments(&strip_test_modules(source, path))
}

/// `code` が、クレート `name` の項目のパス（`name::`）を含むかを返す。
///
/// 名前の末尾だけが一致する別のクレートは含めない。`code` には、`blank_out_noncode` の戻り値を指定する。
pub fn mentions_crate(code: &str, name: &str) -> bool {
    let needle = format!("{name}::");
    let mut from = 0;
    while let Some(at) = code[from..].find(&needle) {
        let at = from + at;
        let before = code[..at].chars().next_back();
        if !before.is_some_and(|c| c.is_alphanumeric() || c == '_') {
            return true;
        }
        from = at + needle.len();
    }
    false
}

/// リテラルとコメントを除いたコードの中で、`needle` が最初に現れるバイトの位置を返す。
pub fn find_in_code(source: &str, needle: &str) -> Option<usize> {
    let mut at = 0;
    while at < source.len() {
        let rest = &source[at..];
        if let Some(len) = skip_literal_or_comment(rest) {
            at += len;
            continue;
        }
        if rest.starts_with(needle) {
            return Some(at);
        }
        at += rest
            .chars()
            .next()
            .expect("残りがあれば1文字は取れる")
            .len_utf8();
    }
    None
}

/// `from` の先頭の `open` に対応する `close` の、直後までのバイト数を返す。
pub fn matching(from: &str, open: char, close: char) -> Option<usize> {
    if !from.starts_with(open) {
        return None;
    }
    let mut depth = 0usize;
    let mut at = 0;

    while at < from.len() {
        let rest = &from[at..];
        if let Some(skip) = skip_literal_or_comment(rest) {
            at += skip;
            continue;
        }
        let ch = rest.chars().next().expect("残りがあれば1文字は取れる");
        if ch == open {
            depth += 1;
        } else if ch == close {
            depth -= 1;
            if depth == 0 {
                return Some(at + ch.len_utf8());
            }
        }
        at += ch.len_utf8();
    }
    None
}

/// `from` の先頭の `<` に対応する `>` の、直後までのバイト数を返す。`->` と `=>` の `>` は数えない。
pub fn matching_angle(from: &str) -> Option<usize> {
    if !from.starts_with('<') {
        return None;
    }
    let mut depth = 0usize;
    let mut at = 0;

    while at < from.len() {
        let rest = &from[at..];
        if let Some(skip) = skip_literal_or_comment(rest) {
            at += skip;
            continue;
        }
        if rest.starts_with("->") || rest.starts_with("=>") {
            at += 2;
            continue;
        }
        let ch = rest.chars().next().expect("残りがあれば1文字は取れる");
        match ch {
            '<' => depth += 1,
            '>' => {
                depth -= 1;
                if depth == 0 {
                    return Some(at + 1);
                }
            }
            _ => {}
        }
        at += ch.len_utf8();
    }
    None
}

/// `after` の先頭の、属性から始まる1つの項目の、終了までのバイト数を返す。
///
/// 波括弧がある項目と、`;` で終了する項目の両方を扱う。
pub fn item_end(after: &str) -> Option<usize> {
    let mut depth = 0usize;
    let mut at = 0;

    while at < after.len() {
        let rest = &after[at..];
        if let Some(skip) = skip_literal_or_comment(rest) {
            at += skip;
            continue;
        }
        let ch = rest.chars().next().expect("残りがあれば1文字は取れる");
        match ch {
            '[' | '(' => depth += 1,
            ']' | ')' => depth = depth.saturating_sub(1),
            ';' if depth == 0 => return Some(at + 1),
            '{' if depth == 0 => {
                let end = at + matching(rest, '{', '}')?;
                let gap = after[end..].len() - after[end..].trim_start().len();
                return Some(if after[end + gap..].starts_with(';') {
                    end + gap + 1
                } else {
                    end
                });
            }
            _ => {}
        }
        at += ch.len_utf8();
    }
    None
}

#[test]
fn the_scanner_still_sees_production_code() {
    let production =
        |path: &Path| production_code_of(&std::fs::read_to_string(path).unwrap(), path);
    let app = &crate::roots::production_roots()[0];
    let files = crate::roots::production_files();
    assert!(files.len() > 10, "{} ファイルしか歩けていない", files.len());

    let total: usize = files.iter().map(|p| production(p).len()).sum();
    assert!(total > 100_000, "本番コードが {total} 文字しか残っていない");

    let session = production(&app.join("engine/game/session.rs"));
    assert!(
        !session.contains("fn a_failed_start_leaves_no_engine"),
        "`#[cfg(test)]` の中を落とせていない"
    );
    assert!(
        session.contains("fn over_line"),
        "本番の関数まで落としている"
    );

    let storage = production(&app.join("storage/mod.rs"));
    assert!(
        storage.contains("pub fn app_cache"),
        "`#[cfg(test)] pub use` の後ろにある本番の宣言まで落としている"
    );
    let root = production(&app.join("lib.rs"));
    assert!(
        root.contains("pub mod workspace"),
        "`#[cfg(test)] mod` の後ろにある本番の宣言まで落としている"
    );

    assert!(
        root.contains("pub const CLOSE_TIMEOUT"),
        "コメントの中の `#[cfg(test)]` を item の始まりとして数えている"
    );
}

#[test]
fn the_stripper_drops_the_item_and_nothing_more() {
    let source = "\
#[cfg(test)]
const ALL: &[u8] = &[];
pub enum Real {
    A,
}
";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    assert!(
        !stripped.contains("const ALL"),
        "テスト用の const が残っている"
    );
    assert!(
        stripped.contains("pub enum Real"),
        "後ろの本番コードまで落としている: {stripped:?}"
    );

    let source = "#[cfg(test)]\nuse a::{b, c};\npub fn real() {}\n";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    assert!(!stripped.contains("use a::"), "テスト用の use が残っている");
    assert!(
        stripped.contains("pub fn real"),
        "後ろの本番コードまで落としている: {stripped:?}"
    );

    let source = "#[cfg(test)]\nmod tests {\n    fn t() { x.unwrap(); }\n}\npub fn real() {}\n";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    assert!(!stripped.contains("unwrap"), "塊の中が残っている");
    assert!(stripped.contains("pub fn real"), "塊の後ろまで落としている");

    let source = "let doc = \"https://example.org\"; let x = v.unwrap();\n";
    let kept = production_code_of(source, Path::new("<テスト>"));
    assert!(
        kept.contains("v.unwrap()"),
        "文字列の中の `//` で行を切っている: {kept:?}"
    );

    let source = "pub fn a() {}\n#[cfg(test)]\nmod t {\n}\npub fn b() {}\n";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    let at = stripped
        .lines()
        .position(|l| l.contains("pub fn b"))
        .expect("本番の関数が消えている");
    assert_eq!(at, 4, "行番号がずれている: {stripped:?}");
}

#[test]
fn no_test_counts_delimiters_by_hand() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests");
    let mut offenders = Vec::new();

    for path in crate::roots::rust_files(&dir) {
        if path.file_name().is_some_and(|name| name == "scanning.rs") {
            continue;
        }

        let source = std::fs::read_to_string(&path).unwrap_or_default();
        let code = blank_out_noncode(&source);
        if code.contains("scanning::") || code.contains("tauri_commands::") {
            continue;
        }
        for smell in counting_by_hand(&blank_out_comments(&source)) {
            offenders.push(format!("{}: {smell}", path.display()));
        }
    }

    assert!(
        offenders.is_empty(),
        "`tests/` で区切り文字を手書きで数えている。`scanning` を使うこと\
         （文字列・文字・コメントを読み飛ばさないと、同じ穴がまた開く）:\n{}",
        offenders.join("\n")
    );
}

fn counting_by_hand(code: &str) -> Vec<String> {
    const DELIMITERS: &str = "{}()[]<>/*\"'\\";
    let is_delimiter_literal = |argument: &str| {
        let body = argument.trim_start_matches(['b', 'r', '#']);
        let Some(body) = body.strip_prefix(['\'', '"']) else {
            return false;
        };
        let Some(inner) = body.trim_end_matches('#').strip_suffix(['\'', '"']) else {
            return false;
        };
        if inner.is_empty() {
            return false;
        }
        if let Some(hex) = inner.strip_prefix("\\u{").and_then(|r| r.strip_suffix('}')) {
            return u32::from_str_radix(hex, 16)
                .ok()
                .and_then(char::from_u32)
                .is_some_and(|c| DELIMITERS.contains(c));
        }
        inner.chars().all(|c| DELIMITERS.contains(c))
    };

    let mut found = Vec::new();
    let mut at = 0;

    while at < code.len() {
        let rest = &code[at..];
        if let Some(len) = skip_literal_or_comment(rest) {
            at += len;
            continue;
        }

        let opener = ["(", ",", "[", "==", "!=", "=>", "="]
            .into_iter()
            .find(|token| rest.starts_with(token));
        if let Some(token) = opener {
            if token != "=>" {
                let head = rest[token.len()..].trim_start();
                if let Some(len) = skip_literal_or_comment(head) {
                    let argument = &head[..len];
                    if is_delimiter_literal(argument) {
                        let name = match token {
                            "(" | "," => {
                                enclosing_call(&code[..at]).unwrap_or_else(|| "?".to_string())
                            }
                            other => other.to_string(),
                        };
                        found.push(format!("{name}({argument})"));
                    }
                }
            }
            at += token.len();
            continue;
        }

        at += rest
            .chars()
            .next()
            .expect("残りがあれば1文字は取れる")
            .len_utf8();
    }
    found
}

fn enclosing_call(head: &str) -> Option<String> {
    let open = head.rfind('(').unwrap_or(head.len());
    let name: String = head[..open]
        .chars()
        .rev()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    (!name.is_empty()).then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brackets_inside_literals_are_not_counted() {
        let source = "{ .split([' ', '{', ',']) }";
        assert_eq!(matching(source, '{', '}'), Some(source.len()));

        let source = "{ br#\"{\"header\":\"# }";
        assert_eq!(matching(source, '{', '}'), Some(source.len()));

        let source = "{ \"a{b\\\"c\" }";
        assert_eq!(matching(source, '{', '}'), Some(source.len()));

        let source = "{ // {\n /* { */ }";
        assert_eq!(matching(source, '{', '}'), Some(source.len()));

        let source = "{ &'static str }";
        assert_eq!(matching(source, '{', '}'), Some(source.len()));

        let source = "{ /* 外 /* 内 */ mod x { */ }";
        assert_eq!(matching(source, '{', '}'), Some(source.len()));
        assert_eq!(
            skip_literal_or_comment("/* /* */ mod x { */"),
            Some(19),
            "入れ子のブロックコメントを最初の `*/` で切り上げている"
        );

        let source = "{ let p = br\"C:\\\"; let q = \"}\"; }";
        assert_eq!(
            matching(source, '{', '}'),
            Some(source.len()),
            "`br\"..\"` を普通の文字列として読み、閉じ引用符を見失っている"
        );
    }

    #[test]
    fn a_paren_scan_survives_a_unit_type_argument() {
        let source = "<F: FnMut() -> (String, u32)>";
        assert_eq!(
            matching_angle(source),
            Some(source.len()),
            "`->` の `>` でジェネリクスを切っている"
        );
        let source = "<F: Fn() -> Vec<(u8, u8)>>";
        assert_eq!(matching_angle(source), Some(source.len()));

        let source = "(app: AppHandle, ch: Channel<()>, file_path: String)";
        let len = matching(source, '(', ')').expect("釣り合わない");
        assert_eq!(len, source.len());
        assert!(source[..len].contains("file_path"));
    }

    #[test]
    fn counting_by_hand_is_caught_whatever_the_method_is() {
        let caught = |code: &str| !counting_by_hand(code).is_empty();

        for code in [
            "s.find('{')",
            "s.contains('{')",
            "s.ends_with('}')",
            "s.strip_prefix(\"//\")",
            "s.split_once('(')",
            "s.splitn(2, '{')",
            "s.match_indices(\"*/\")",
            "s.trim_matches('\"')",
            "s.rfind('}')",
            "s.matches('{').count()",
            "s.find(\n    '{',\n)",
            "if c == '{' { }",
            "if b != b'{' { }",
            "const OPEN: char = '{';",
            "s.split(['{'])",
            "s.find('\\u{7b}')",
        ] {
            assert!(caught(code), "手書きの数え方を拾えていない: {code}");
        }

        for code in [
            "s.find(\"validate_under_root\")",
            "s.contains(\"mod scanning;\")",
            "s.split(',')",
            "if kind == 'a' { }",
            "s.starts_with(\"pub fn \")",
        ] {
            assert!(
                !caught(code),
                "区切り文字でないリテラルを手書きの数えとして拾っている: {code}"
            );
        }
    }

    #[test]
    fn comments_do_not_look_like_code() {
        let source = "/// `#[cfg(test)] mod tests` からは見られない\npub const X: u8 = 1;\n";
        assert_eq!(find_in_code(source, "#[cfg(test)]"), None);

        let source = "const A: &str = \"パターンは /* を含める\";\npub fn real() {}\n";
        let blanked = blank_out_comments(source);
        assert!(
            blanked.contains("pub fn real"),
            "文字列の中の `/*` で残りを捨てている: {blanked:?}"
        );
        assert_eq!(
            blanked.lines().count(),
            source.lines().count(),
            "行数が変わっている"
        );

        let blanked = blank_out_comments("// mod tests {\nuse a::b;\n");
        assert!(
            !blanked.contains("mod"),
            "コメントが残っている: {blanked:?}"
        );
        assert!(blanked.contains("use a::b;"), "コードまで潰している");

        let blanked = blank_out_comments("let s = \"keep me\"; // drop me\n");
        assert!(blanked.contains("keep me"));
        assert!(!blanked.contains("drop me"));

        let source = "// コメント\nlet s = \"日本語の文字列\";\nfn f() {}\n";
        assert_eq!(
            blank_out_comments(source).len(),
            blank_out_noncode(source).len(),
            "潰し方でバイト長が変わっている"
        );
        assert_eq!(
            blank_out_comments(source).len(),
            source.len(),
            "潰すと元よりバイト長が縮んでいる"
        );

        let source = "let s = r#\"/// 説明（表の E1）\"#;\n/// 本物（表の E4）\nfn f() {}\n";
        let blanked = blank_out_strings(source);
        assert!(
            !blanked.contains("E1"),
            "文字列の中の doc を残している: {blanked:?}"
        );
        assert!(
            blanked.contains("E4"),
            "本物の doc まで潰している: {blanked:?}"
        );
        assert_eq!(blanked.len(), source.len(), "バイト長が変わっている");
    }

    #[test]
    fn a_crate_name_is_matched_at_a_word_boundary() {
        assert!(mentions_crate("fn f(app: tauri::AppHandle) {}", "tauri"));
        assert!(mentions_crate("use ::tauri::AppHandle;", "tauri"));
        assert!(mentions_crate("tauri::Emitter", "tauri"));

        assert!(!mentions_crate(
            "mod not_tauri { }\nnot_tauri::MARK;",
            "tauri"
        ));
        assert!(!mentions_crate("mock_tauri::AppHandle", "tauri"));
        assert!(!mentions_crate("let tauri = 1;", "tauri"));

        assert!(mentions_crate("mock_tauri::X; tauri::Y;", "tauri"));
    }

    #[test]
    fn an_item_ends_at_the_semicolon_outside_brackets() {
        assert_eq!(item_end("const A: u8 = 1;\nrest"), Some(16));
        let source = "const S: [&str; 3] = [\"a\", \"b\", \"c\"];\nrest";
        let end = item_end(source).expect("終わりが見つからない");
        assert!(source[..end].ends_with("];"), "{:?}", &source[..end]);
        let source = "mod tests {\n fn t() { }\n}\nrest";
        let end = item_end(source).expect("終わりが見つからない");
        assert!(source[..end].ends_with('}'), "{:?}", &source[..end]);
        assert_eq!(item_end("use a::{b, c};\nrest"), Some(14));
    }
}
