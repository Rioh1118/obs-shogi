use std::fs;
use std::path::PathBuf;

mod roots;
mod scanning;
use scanning::{
    blank_out_comments, blank_out_noncode, find_in_code, item_end, skip_literal_or_comment,
};

const MIN_PHRASE: usize = 10;

const MARK: &str = "\"refusing to write: ";

const ERR_FORMS: [&str; 4] = ["return Err", "ok_or_else(", "ok_or(", ".map_err("];

fn index_cache_src() -> String {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/search/cache/format.rs");
    fs::read_to_string(&p).unwrap_or_else(|e| panic!("{} を読めない: {e}", p.display()))
}

fn fn_names(src: &str) -> Vec<String> {
    blank_out_noncode(src)
        .lines()
        .filter_map(|l| {
            let rest = l.trim().strip_prefix("fn ")?;
            let name: String = rest
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_')
                .collect();
            (!name.is_empty()).then_some(name)
        })
        .collect()
}

fn body_of(src: &str, name: &str) -> String {
    let head = format!("fn {name}");
    let Some(i) = find_in_code(src, &head) else {
        panic!("`{head}` が無い");
    };
    let len = item_end(&src[i..]).unwrap_or(src.len() - i);
    blank_out_comments(src)[i..i + len].to_owned()
}

fn longest_fixed_part(literal: &str) -> String {
    let joined = fold_escapes(&join_line_continuations(literal));
    let mut best = String::new();
    for (i, seg) in joined.split('{').enumerate() {
        let fixed = if i == 0 {
            seg
        } else {
            seg.split_once('}').map(|(_, tail)| tail).unwrap_or("")
        };
        let fixed = fixed.trim();
        if fixed.len() > best.len() {
            best = fixed.to_owned();
        }
    }
    unfold_escapes(&best)
}

fn fold_escapes(s: &str) -> String {
    s.replace("{{", &OPEN.to_string())
        .replace("}}", &CLOSE.to_string())
        .replace("\\\"", &QUOTE.to_string())
}

const OPEN: char = '\u{1}';
const CLOSE: char = '\u{2}';
const QUOTE: char = '\u{3}';

fn unfold_escapes(s: &str) -> String {
    s.replace(OPEN, "{")
        .replace(CLOSE, "}")
        .replace(QUOTE, "\\\"")
}

// Rust の文字列リテラルは、行の末尾の `\` の後の改行と、次の行の先頭の空白を含まない。
fn join_line_continuations(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('\\') {
        out.push_str(&rest[..at]);
        let tail = &rest[at + 1..];
        match tail.strip_prefix('\n') {
            Some(next) => rest = next.trim_start(),
            None => {
                out.push('\\');
                rest = tail;
            }
        }
    }
    out.push_str(rest);
    out
}

fn refusal_phrases(encode_all_body: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = encode_all_body;
    let exits: usize = ERR_FORMS
        .iter()
        .map(|f| count_in_code(encode_all_body, f))
        .sum();
    while let Some(at) = rest.find(MARK) {
        let from_quote = &rest[at..];
        let len = skip_literal_or_comment(from_quote)
            .unwrap_or_else(|| panic!("文字列リテラルとして読めない: {from_quote:.40}"));
        let literal = &from_quote[1..len - 1];
        let body = literal
            .strip_prefix("refusing to write: ")
            .unwrap_or(literal);
        found.push(longest_fixed_part(body));
        rest = &from_quote[len..];
    }
    assert_eq!(
        found.len(),
        exits,
        "`encode_all` が `Err` を作るのが {exits} 箇所に対し、\
         `refusing to write: ` で始まる文言は {}。\
         文言はこの接頭辞で始めること。数え方は `ERR_FORMS`",
        found.len()
    );
    found
}

fn count_in_code(src: &str, needle: &str) -> usize {
    let mut n = 0;
    let mut at = 0;
    while let Some(i) = find_in_code(&src[at..], needle) {
        n += 1;
        at += i + needle.len();
    }
    n
}

#[test]
fn no_guard_test_uses_a_spelling_outside_the_convention() {
    const OUTSIDE: [&str; 3] = ["_rejected", "_denied", "_not_read"];

    let src = index_cache_src();
    let offenders: Vec<String> = fn_names(&src)
        .into_iter()
        .filter(|n| OUTSIDE.iter().any(|w| n.ends_with(w)))
        .collect();

    assert!(
        offenders.is_empty(),
        "規約の外の綴りで名乗っている。`_not_written` / `_refused` / \
         `_neither_written_nor_read` のどれかにすること:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn every_refusal_to_write_is_named_by_a_test() {
    let src = index_cache_src();
    let phrases = refusal_phrases(&body_of(&src, "encode_all"));
    assert!(
        !phrases.is_empty(),
        "`encode_all` に `refusing to write:` が1つも無い。検査が消えたか、綴りが変わった"
    );

    let short: Vec<&String> = phrases.iter().filter(|p| p.len() < MIN_PHRASE).collect();
    assert!(
        short.is_empty(),
        "検査の文言の固定部分が短すぎる。`contains` が題材に当たって検査が恒真になる。\
         書式指定の間に句を1つ入れること:\n{}",
        short
            .iter()
            .map(|s| s.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    );

    let write_side: String = fn_names(&src)
        .into_iter()
        .filter(|n| n.ends_with("_not_written") || n.ends_with("_neither_written_nor_read"))
        .map(|n| body_of(&src, &n))
        .collect();

    let missing: Vec<&str> = phrases
        .iter()
        .map(String::as_str)
        .filter(|p| !write_side.contains(p))
        .collect();

    assert!(
        missing.is_empty(),
        "この文言を `contains` で見ている書き側のテストが無い。\
         `is_err()` だけで終わらせないこと:\n{}",
        missing.join("\n")
    );
}

#[test]
fn no_header_check_is_named_like_a_structural_guard() {
    const CONVENTION: [&str; 3] = ["_not_written", "_refused", "_neither_written_nor_read"];
    const HEADER: [&str; 4] = ["MAGIC", "VERSION", "root_hash", "header_for"];

    let src = index_cache_src();
    let offenders: Vec<String> = fn_names(&src)
        .into_iter()
        .filter(|n| CONVENTION.iter().any(|w| n.ends_with(w)))
        .filter(|n| {
            let body = body_of(&src, n);
            HEADER.iter().any(|h| body.contains(h))
        })
        .collect();

    assert!(
        offenders.is_empty(),
        "ヘッダの検査が構造の検査の綴りを名乗っている。何を守っているかを\
         名前に持たせること（`..._cannot_be_read` など）:\n{}",
        offenders.join("\n")
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_phrase_is_the_longest_part_between_the_format_holes() {
        assert_eq!(
            longest_fixed_part("bucket {b} is not sorted"),
            "is not sorted"
        );
        assert_eq!(
            longest_fixed_part("node_id {} is out of range for file {} (nodes {nodes})"),
            "is out of range for file"
        );
    }

    #[test]
    fn a_message_that_is_all_format_holes_yields_nothing() {
        assert_eq!(longest_fixed_part("{n} {b}"), "");
        assert!("".len() < MIN_PHRASE);
    }

    #[test]
    fn escaped_braces_are_not_format_holes() {
        assert_eq!(
            longest_fixed_part("the shape {{node}} is not writable here"),
            "the shape {node} is not writable here"
        );
    }

    #[test]
    fn folding_and_unfolding_lands_on_the_source_spelling() {
        for (input, want) in [
            ("plain", "plain"),
            ("{{node}}", "{node}"),
            ("a \\\"b\\\" c", "a \\\"b\\\" c"),
            ("{{a}} and \\\"b\\\"", "{a} and \\\"b\\\""),
        ] {
            assert_eq!(
                unfold_escapes(&fold_escapes(input)),
                want,
                "戻し先が違う: {input}"
            );
        }
    }

    #[test]
    fn a_quote_inside_a_phrase_comes_back_escaped() {
        assert_eq!(
            longest_fixed_part("the path \\\"a\\\" must be under {root}"),
            "the path \\\"a\\\" must be under"
        );
    }

    #[test]
    fn an_escaped_quote_is_folded_before_splitting() {
        assert_eq!(
            longest_fixed_part("file \\\"{}\\\" has no node table at all"),
            "\\\" has no node table at all"
        );
    }

    #[test]
    fn a_continued_line_joins_without_its_indent() {
        assert_eq!(
            longest_fixed_part("fork range {}+{} is out of the fork table \\\n     for file {f}"),
            "is out of the fork table for file"
        );
    }
}
