mod scanning;

use scanning::{blank_out_noncode, production_code_of};

use std::fs;
use std::path::{Path, PathBuf};

const SEARCH_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/search");
const THE_EMITTER: &str = "emit.rs";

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

fn direct_emits(code: &str) -> Vec<usize> {
    blank_out_noncode(code)
        .lines()
        .enumerate()
        .filter(|(_, line)| line.contains(".emit") || line.contains("Emitter"))
        .map(|(i, _)| i + 1)
        .collect()
}

#[test]
fn search_sends_events_only_through_the_logging_emitter() {
    let files = rust_files(Path::new(SEARCH_DIR));
    assert!(files.len() > 10, "`search/` のファイルを拾えていない");

    let mut offenders = Vec::new();
    for path in files {
        if path.file_name().is_some_and(|n| n == THE_EMITTER) {
            continue;
        }
        let code = production_code_of(&fs::read_to_string(&path).unwrap(), &path);
        for line in direct_emits(&code) {
            offenders.push(format!("{}:{line}", path.display()));
        }
    }

    assert!(
        offenders.is_empty(),
        "`search/` が画面へ直に送っている。`crate::search::emit::emit` を通すこと:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_scanner_tells_a_call_from_a_mention() {
    assert_eq!(direct_emits("    let _ = app.emit(EVT, p);"), [1]);
    assert_eq!(
        direct_emits("    emit(app,\n        EVT, p);\n    app\n        .emit(EVT, p);"),
        [4]
    );
    assert_eq!(direct_emits("use tauri::{AppHandle, Emitter};"), [1]);
    assert_eq!(direct_emits("    app.emit_to(\"main\", EVT, p);"), [1]);
    assert_eq!(direct_emits("    tauri::Emitter::emit(&app, EVT, p);"), [1]);
    assert!(direct_emits("    // app.emit(EVT, p) は使わない\n    let s = \".emit(\";").is_empty());
    assert!(direct_emits("    emit(app, EVT, p);").is_empty());
}
