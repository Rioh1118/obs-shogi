mod scanning;
use scanning::{blank_out_comments, matching};

use std::fs;
use std::path::{Path, PathBuf};

const ALLOWED_BEFORE_INPUT: [&str; 5] = [
    "validate_book_path(&",
    "truncate_path(&",
    "join_error(",
    "to_book_key(&",
    "to_book_key(",
];

const EXPECTED_LOG_LINES: usize = 6;

const HEAVY_CALLS: [&str; 4] = ["open_at(", "reader.lookup(", "drop(value)", "walk_lines("];

fn entry_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/book/commands.rs")
}

fn logging_files() -> Vec<PathBuf> {
    let book = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/book");
    vec![book.join("commands.rs"), book.join("walk.rs")]
}

fn entry_source() -> String {
    let raw = fs::read_to_string(entry_path()).expect("入口が読めない");
    let code = blank_out_comments(&raw);
    match code.find("\nmod tests {") {
        Some(at) => code[..at].to_string(),
        None => code,
    }
}

fn body_of(code: &str, name: &str) -> Option<String> {
    let head = format!("fn {name}");
    let at = code
        .match_indices(&head)
        .find(|(i, _)| matches!(code[i + head.len()..].chars().next(), Some('(') | Some('<')))
        .map(|(i, _)| i)?;
    let open = code[at..].find('{')? + at;
    let close = matching(&code[open..], '{', '}')? + open;
    Some(code[open..=close].to_string())
}

#[test]
fn the_heavy_calls_stay_off_the_async_runtime() {
    let code = entry_source();
    let lines: Vec<&str> = code.lines().collect();

    let mut offenders = Vec::new();
    let mut scanned = 0;

    for (number, line) in lines.iter().enumerate() {
        if !HEAVY_CALLS.iter().any(|call| line.contains(call)) {
            continue;
        }
        scanned += 1;
        let from = number.saturating_sub(3);
        let block = lines[from..=number].join("\n");
        if escapes_the_async_runtime(&block) {
            continue;
        }
        offenders.push(format!(
            "src/book/commands.rs:{}  {}",
            number + 1,
            line.trim()
        ));
    }

    assert_eq!(
        scanned,
        HEAVY_CALLS.len(),
        "重い呼び出しを {scanned} 本しか見ていない。\
         綴りが変わったなら HEAVY_CALLS を直すこと"
    );
    assert!(
        offenders.is_empty(),
        "重い処理が async ランタイムのワーカで走る:\n{}\n\
         `tauri::async_runtime::spawn_blocking` へ包むこと。",
        offenders.join("\n")
    );
}

fn macro_call_at(code: &str, lines: &[&str], number: usize) -> String {
    let from: usize = lines[..number].iter().map(|l| l.len() + 1).sum();
    let Some(open) = code[from..].find('(').map(|at| from + at) else {
        return lines[number].to_string();
    };
    match matching(&code[open..], '(', ')') {
        Some(close) => code[from..=open + close].to_string(),
        None => lines[number].to_string(),
    }
}

#[test]
fn the_log_line_truncates_the_path() {
    let mut offenders = Vec::new();
    let mut scanned = 0;

    for path in logging_files() {
        scan_log_lines(&path, &mut scanned, &mut offenders);
    }

    assert_eq!(
        scanned, EXPECTED_LOG_LINES,
        "log の行が {scanned} 本。増減したなら EXPECTED_LOG_LINES を実測へ直すこと"
    );
    assert!(
        offenders.is_empty(),
        "利用者の入力をそのままログへ書いている:\n{}\n\
         `truncate_path` を通すこと（ログは 200KB でローテートする）。",
        offenders.join("\n")
    );
}

fn scan_log_lines(path: &Path, scanned: &mut usize, offenders: &mut Vec<String>) {
    let raw = fs::read_to_string(path).expect("ログを書くファイルが読めない");
    let code = blank_out_comments(&raw);
    let code = code
        .split_once("#[cfg(test)]")
        .map_or(code.as_str(), |(body, _)| body)
        .to_string();
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let lines: Vec<&str> = code.lines().collect();

    for (number, line) in lines.iter().enumerate() {
        if !line.contains("log::") {
            continue;
        }
        *scanned += 1;
        let block = macro_call_at(&code, &lines, number);
        if !logs_a_raw_path(&block) {
            continue;
        }
        offenders.push(format!("src/book/{name}:{}  {}", number + 1, line.trim()));
    }

    for field in [".path", ".sfen"] {
        for (at, _) in code.match_indices(field) {
            let head = code[..at]
                .rfind(|c: char| !c.is_alphanumeric() && c != '_' && c != '.')
                .map_or(0, |b| b + 1);
            let chain = &code[head..at + field.len()];
            if !chain.starts_with("input.") {
                continue;
            }

            if ALLOWED_BEFORE_INPUT
                .iter()
                .any(|allowed| code[..head].ends_with(allowed))
            {
                continue;
            }
            let line = code[..head].matches('\n').count() + 1;
            offenders.push(format!(
                "src/book/{name}:{line}  {chain} を素のまま持ち回している"
            ));
        }
    }
}

#[test]
fn the_recovery_matches_the_call_site() {
    let code = entry_source();

    let open = body_of(&code, "open_book_inner").expect("open_book_inner が見つからない");
    let lookup = body_of(&code, "lookup_inner").expect("lookup_inner が見つからない");

    assert!(
        open.contains("join_error(") && !open.contains("Some("),
        "open の途中ではハンドルがまだ無い。`join_error` には `None` を渡すこと:\n{open}"
    );
    assert!(
        lookup.contains("join_error(") && lookup.contains("Some(input.handle)"),
        "lookup では引いた先のハンドルがある。`join_error` にはそれを渡すこと:\n{lookup}"
    );
}

#[test]
fn the_only_place_that_records_failures_still_records_them() {
    let code = entry_source();
    let logged = body_of(&code, "logged").expect("logged が見つからない");

    assert!(
        logged.contains("log::"),
        "`logged` は失敗をログに残すためだけに在る。\
         書かなくなっても戻り値は変わらないので、\
         「定跡が開けない」という報告を受けたときに原因を切り分けられなくなる:\n{logged}"
    );
}

#[test]
fn a_known_offender_is_still_caught() {
    assert!(!escapes_the_async_runtime(
        "    let opened = open_at(&path);"
    ));
    assert!(escapes_the_async_runtime(
        "    spawn_blocking(move || open_at(&path))"
    ));
    assert!(escapes_the_async_runtime(
        "    tauri::async_runtime::spawn_blocking(\n        move || open_at(&path),\n    )"
    ));

    assert!(logs_a_raw_path(
        r#"log::info!("[cmd] open_book path={}", input.path);"#
    ));
    assert!(!logs_a_raw_path(
        r#"log::info!("[cmd] open_book path={}", truncate_path(&input.path));"#
    ));
    assert!(!logs_a_raw_path(r#"log::info!("[cmd] closed={closed}");"#));
    assert!(logs_a_raw_path(
        "log::info!(\"path={}\", input.path);\n    let _shown = truncate_path(&input.path);"
    ));
    assert!(logs_a_raw_path(
        "log::info!(\n        \"[cmd] open_book handle={} format={} path={}\",\n\
         \x20       0u64,\n        \"db\",\n        input.path\n    )"
    ));
    assert!(!logs_a_raw_path(
        "log::info!(\n        \"path={}\",\n        truncate_path(&input.path)\n    );"
    ));

    let sample = "async fn f(a: u8) -> u8 {\n    if a > 0 {\n        return 1;\n    }\n    0\n}\nfn g() {}\n";
    let body = body_of(sample, "f").expect("本体を切り出せない");
    assert!(body.contains("return 1;"), "{body}");
    assert!(!body.contains("fn g"), "本体を跨いで切り出している: {body}");
    assert!(body_of(sample, "missing").is_none());
    let generic = "fn logged<T>(x: T) -> T {\n    x\n}\n";
    assert!(body_of(generic, "logged").is_some());
    assert!(body_of(generic, "log").is_none());
}

fn escapes_the_async_runtime(block: &str) -> bool {
    block.contains("spawn_blocking")
}

fn logs_a_raw_path(block: &str) -> bool {
    PATH_SPELLINGS.iter().any(|spelling| {
        block
            .match_indices(spelling)
            .any(|(at, _)| !block[..at].ends_with("truncate_path(&"))
    })
}

const PATH_SPELLINGS: [&str; 3] = ["input.path", "info.path", " path,"];
