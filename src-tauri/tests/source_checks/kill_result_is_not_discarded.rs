use crate::roots;
use crate::scanning::{production_code_of, skip_literal_or_comment};

use std::fs;
use std::path::{Path, PathBuf};

fn production_code(path: &Path) -> String {
    production_code_of(&fs::read_to_string(path).unwrap_or_default(), path)
}

fn sources() -> Vec<PathBuf> {
    roots::production_files().into_iter().collect()
}

const KILL_CALL: &str = "start_kill(";

fn kill_call_heads(code: &str) -> Vec<(usize, String)> {
    let mut heads = Vec::new();
    let mut start = 0;
    let mut at = 0;
    while at < code.len() {
        let rest = &code[at..];
        if let Some(len) = skip_literal_or_comment(rest) {
            at += len;
            continue;
        }
        if rest.starts_with(KILL_CALL) {
            let head = code[start..at].split_whitespace().collect::<Vec<_>>();
            heads.push((code[..at].matches('\n').count() + 1, head.join(" ")));
            at += KILL_CALL.len();
            continue;
        }
        let ch = rest.chars().next().expect("残りがあれば1文字は取れる");
        if matches!(ch, ';' | '{' | '}') {
            start = at + ch.len_utf8();
        }
        at += ch.len_utf8();
    }
    heads
}

fn discards_result(head: &str) -> bool {
    let words: Vec<&str> = head.split_whitespace().collect();
    let binds_to_underscore = words
        .windows(2)
        .any(|pair| pair[0] == "let" && pair[1].starts_with('_'));
    let passes_to_drop = head.match_indices("drop(").any(|(at, _)| {
        !head[..at]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_alphanumeric() || c == '_')
    });
    binds_to_underscore || passes_to_drop
}

#[test]
fn a_failed_kill_is_never_discarded() {
    let mut offenders = Vec::new();

    for path in sources() {
        for (line, head) in kill_call_heads(&production_code(&path)) {
            if discards_result(&head) {
                offenders.push(format!("{}:{line}  {head}{KILL_CALL}", path.display()));
            }
        }
    }

    assert!(
        offenders.is_empty(),
        "`kill` の戻り値を捨てている。失敗した回はプロセスが残るので、\
         `Err` を1行残すこと:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_scanner_still_sees_the_kill_call_sites() {
    let calls: Vec<String> = sources()
        .iter()
        .flat_map(|path| {
            kill_call_heads(&production_code(path))
                .into_iter()
                .map(|(line, head)| format!("{}:{line}  {head}", path.display()))
                .collect::<Vec<_>>()
        })
        .collect();

    assert!(
        !calls.is_empty(),
        "`{KILL_CALL}` の呼び出しが見つからない。綴りが変わったなら `KILL_CALL` を直すこと"
    );
}

fn discarded(code: &str) -> Vec<bool> {
    kill_call_heads(code)
        .into_iter()
        .map(|(_, head)| discards_result(&head))
        .collect()
}

#[test]
fn the_predicates_split_reading_from_discarding() {
    for code in [
        "        let _ = self.child.start_kill();",
        "        let _ = self\n            .child\n            .start_kill();",
        "        let _outcome = child.start_kill();",
        "        let _: io::Result<()> = child.start_kill();",
        "        drop(child.start_kill());",
        "        std::mem::drop(child.start_kill());",
        "        let _ = log_after(\"{;}\", child.start_kill());",
    ] {
        assert_eq!(discarded(code), [true], "捨てる形を見逃している: {code}");
    }

    for code in [
        "        let outcome = child.start_kill();",
        "        match self.child.start_kill() {",
        "        let _ = before();\n        match child.start_kill() {",
        "        let dropped = child.start_kill();",
    ] {
        assert_eq!(
            discarded(code),
            [false],
            "読む形を捨てる形と読んでいる: {code}"
        );
    }
}
