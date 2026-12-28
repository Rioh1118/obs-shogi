mod scanning;

use scanning::{find_in_code, matching, production_code_of};

use std::fs;
use std::path::{Path, PathBuf};

const MARKER: &str = "timed out";
const CONSTRUCTOR: &str = "EngineError::Timeout(";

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

fn engine_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/engine")
}

fn timeout_arguments(source: &str, path: &Path) -> Vec<String> {
    let code = production_code_of(source, path);
    let mut found = Vec::new();
    let mut from = 0;

    while let Some(at) = find_in_code(&code[from..], CONSTRUCTOR) {
        let open = from + at + CONSTRUCTOR.len() - 1;
        let len = matching(&code[open..], '(', ')').unwrap_or_else(|| {
            panic!(
                "{}: `{CONSTRUCTOR}` の括弧が釣り合わない。走査が壊れている",
                path.display()
            )
        });
        let argument = code[open + 1..open + len - 1].trim().to_string();
        let after = code[open + len..].trim_start();
        let is_arm = after.trim_start_matches(')').trim_start().starts_with("=>");
        if argument != "_" && !is_arm {
            found.push(argument);
        }
        from = open + len;
    }
    found
}

#[test]
fn every_timeout_carries_the_marker() {
    let mut offenders = Vec::new();

    for path in rust_files(&engine_dir()) {
        let source = fs::read_to_string(&path).unwrap_or_default();
        let relative = path
            .strip_prefix(engine_dir())
            .unwrap_or(&path)
            .to_path_buf();
        for argument in timeout_arguments(&source, &path) {
            let head = argument
                .split_once('"')
                .map(|(_, rest)| rest)
                .unwrap_or(&argument);
            if !head.starts_with(MARKER) && !head.starts_with("{TIMED_OUT}") {
                offenders.push(format!("{}  {argument}", relative.display()));
            }
        }
    }

    assert!(
        offenders.is_empty(),
        "時間切れの `Err` に `{MARKER}` の目印が無い。\
         フロントはこれを「設定の誤り」に分類して、再試行で通る失敗を行き止まりとして案内する:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_scanner_finds_the_timeouts() {
    let found: usize = rust_files(&engine_dir())
        .iter()
        .map(|path| {
            let source = fs::read_to_string(path).unwrap_or_default();
            timeout_arguments(&source, path).len()
        })
        .sum();

    assert!(
        found >= 3,
        "時間切れの構築を {found} 件しか拾えていない。走査が空振りしている"
    );
}

#[test]
fn a_sample_inside_a_test_module_is_not_required_to_carry_it() {
    let source = "\
fn real() -> Result<(), EngineError> {
    Err(EngineError::Timeout(\"timed out waiting\".to_string()))
}

#[cfg(test)]
mod tests {
    fn sample() {
        let _ = EngineError::Timeout(\"blocked\".to_string());
    }
}
";
    let found = timeout_arguments(source, Path::new("<テスト>"));
    assert_eq!(
        found.len(),
        1,
        "見本まで拾っている、または本番を落としている: {found:?}"
    );
    assert!(found[0].contains(MARKER));
}

#[test]
fn a_wrapped_arm_that_takes_the_reason_apart_is_not_a_construction() {
    let source = "\
fn log_it(e: Result<(), EngineError>) {
    match e {
        Err(EngineError::Timeout(why)) => log(why),
        _ => {}
    }
}
";
    let found = timeout_arguments(source, Path::new("<テスト>"));
    assert!(
        found.is_empty(),
        "包まれたマッチアームを構築として拾っている: {found:?}"
    );
}
