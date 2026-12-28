mod roots;
mod scanning;

use scanning::{production_code_of, skip_literal_or_comment};

use std::fs;
use std::path::{Path, PathBuf};

fn rust_files(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return found;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            found.extend(rust_files(&path));
        } else if path.extension().is_some_and(|e| e == "rs") {
            found.push(path);
        }
    }
    found.sort();
    found
}

fn production_code(path: &Path) -> String {
    production_code_of(&fs::read_to_string(path).unwrap_or_default(), path)
}

fn sources() -> Vec<PathBuf> {
    roots::production_roots()
        .iter()
        .flat_map(|r| rust_files(r))
        .collect()
}

const KILL_CALL: &str = "kill_and_wait(";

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
        calls.len() >= 2,
        "`kill_and_wait` の呼び出し箇所を {} 件しか見つけられていない。\
         綴りが変わったなら `KILL_CALL` を直すこと",
        calls.len()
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
        "        let _ = self.child.kill_and_wait(KILL_TIMEOUT).await;",
        "        let _ = self\n            .child\n            .kill_and_wait(KILL_TIMEOUT)\n            .await;",
        "        let _outcome = child.kill_and_wait(KILL_TIMEOUT).await;",
        "        let _: KillOutcome = child.kill_and_wait(KILL_TIMEOUT).await;",
        "        drop(child.kill_and_wait(KILL_TIMEOUT).await);",
        "        std::mem::drop(child.kill_and_wait(KILL_TIMEOUT).await);",
        "        let _ = log_after(\"{;}\", child.kill_and_wait(KILL_TIMEOUT).await);",
    ] {
        assert_eq!(discarded(code), [true], "捨てる形を見逃している: {code}");
    }

    for code in [
        "        let outcome = child.kill_and_wait(KILL_TIMEOUT).await;",
        "        match self.child.kill_and_wait(KILL_TIMEOUT).await {",
        "        let _ = before();\n        match child.kill_and_wait(KILL_TIMEOUT).await {",
        "        let dropped = child.kill_and_wait(KILL_TIMEOUT).await;",
    ] {
        assert_eq!(
            discarded(code),
            [false],
            "読む形を捨てる形と読んでいる: {code}"
        );
    }

    assert!(kill_call_heads("if let Err(e) = child.start_kill() {").is_empty());
}
