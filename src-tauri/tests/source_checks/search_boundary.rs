use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::roots::rust_files;
use crate::scanning::{blank_out_noncode, mentions_crate, production_code_of};

const SEARCH_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/search");

/// `src/search/` のモジュール。後のモジュールだけが、前のモジュールを使用できる。
const ORDER: [&str; 17] = [
    "message",
    "types",
    "position",
    "store",
    "scan",
    "read",
    "index",
    "catalog",
    "cache",
    "status",
    "warnings",
    "events",
    "indexing",
    "query",
    "state",
    "tauri_host",
    "commands",
];

const USES_TAURI: [&str; 2] = ["tauri_host", "commands"];

fn module_of(path: &Path) -> String {
    let relative = path.strip_prefix(SEARCH_DIR).expect("search/ の外");
    let first = relative.iter().next().expect("空のパス");
    first.to_string_lossy().trim_end_matches(".rs").to_string()
}

/// テストを除いた、`search/` の全部のファイルのモジュールの名前と、コード。
fn production() -> Vec<(String, PathBuf, String)> {
    let files: Vec<_> = rust_files(Path::new(SEARCH_DIR))
        .into_iter()
        .filter(|path| {
            !["tests.rs", "fixtures.rs", "hits_golden.rs"]
                .iter()
                .any(|name| path.ends_with(name))
        })
        .map(|path| {
            let source = fs::read_to_string(&path).expect("読めない");
            let code = blank_out_noncode(&production_code_of(&source, &path));
            (module_of(&path), path, code)
        })
        .collect();
    assert!(files.len() > 25, "`search/` を列挙できていない");
    files
}

fn used_modules(code: &str) -> BTreeSet<String> {
    code.split("search::")
        .skip(1)
        .flat_map(|rest| match rest.strip_prefix('{') {
            Some(group) => {
                let group = group.split(';').next().unwrap_or_default();
                group.split(',').map(leading_name).collect()
            }
            None => vec![leading_name(rest)],
        })
        .filter(|name| ORDER.contains(&name.as_str()))
        .collect()
}

fn leading_name(rest: &str) -> String {
    rest.trim_start()
        .chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect()
}

fn position(module: &str) -> usize {
    ORDER
        .iter()
        .position(|name| *name == module)
        .unwrap_or_else(|| panic!("`{module}` を `ORDER` に追加すること"))
}

#[test]
fn search_modules_only_use_the_ones_before_them() {
    let mut used = 0;
    let mut offenders = Vec::new();
    for (module, path, code) in production() {
        if module == "mod" {
            continue;
        }
        for other in used_modules(&code) {
            used += 1;
            if position(&other) > position(&module) {
                offenders.push(format!("{}: {module} → {other}", path.display()));
            }
        }
    }
    assert!(used > 40, "依存を {used} 件しか読み取れていない");
    assert!(
        offenders.is_empty(),
        "前のモジュールが、後のモジュールを使用している:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn only_the_entrances_of_the_search_use_tauri() {
    let users: BTreeSet<String> = production()
        .into_iter()
        .filter(|(_, _, code)| mentions_crate(code, "tauri"))
        .map(|(module, ..)| module)
        .collect();
    assert_eq!(users, USES_TAURI.map(String::from).into());
}

#[test]
fn search_sends_events_only_through_the_logging_host() {
    let emitters: Vec<String> = production()
        .into_iter()
        .filter(|(_, _, code)| code.contains("Emitter"))
        .map(|(module, ..)| module)
        .collect();
    assert_eq!(
        emitters,
        ["tauri_host"],
        "発行に失敗したことをログに出力しない経路がある"
    );
}

#[test]
fn no_search_command_returns_a_bare_string_error() {
    let commands: String = production()
        .into_iter()
        .filter(|(module, ..)| module == "commands")
        .map(|(_, _, code)| code)
        .collect();
    assert_eq!(commands.matches("#[tauri::command]").count(), 3);
    assert_eq!(
        commands.matches(", String>").count(),
        0,
        "`ScreenMessage` ではない文を画面に返している"
    );
}

#[test]
fn the_scanner_reads_single_and_grouped_paths() {
    let code = "use crate::search::store::segment;\nuse crate::search::{scan, read::content};\n";
    let expected = ["read", "scan", "store"].map(String::from);
    assert_eq!(used_modules(code), expected.into());
}
