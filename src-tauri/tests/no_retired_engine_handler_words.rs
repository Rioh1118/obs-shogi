mod roots;

use std::fs;
use std::path::{Path, PathBuf};

const RETIRED: [&str; 9] = [
    "UsiEngineHandler",
    "handler.kill()",
    "classify_kill_failure",
    "output_ended",
    "kill().unwrap()",
    "KillRequest",
    "`EngineChild::kill`",
    "`protocol.rs` の `KILL_TIMEOUT`",
    "convert_option_params",
];

const SELF_NAME: &str = "no_retired_engine_handler_words.rs";

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("src-tauri の親がリポジトリのルート")
        .to_path_buf()
}

fn files_with(dir: &Path, extension: &str, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            files_with(&path, extension, found);
        } else if path.extension().is_some_and(|e| e == extension) {
            found.push(path);
        }
    }
}

fn sources() -> Vec<PathBuf> {
    let root = repo_root();
    let mut found = Vec::new();
    for dir in roots::production_roots() {
        files_with(&dir, "rs", &mut found);
    }
    files_with(&root.join("src-tauri/tests"), "rs", &mut found);
    files_with(&root.join("docs"), "md", &mut found);
    for name in ["CONTRIBUTING.md", "CLAUDE.md", "README.md"] {
        let path = root.join(name);
        if path.exists() {
            found.push(path);
        }
    }
    found.retain(|path| !matches!(path.file_name(), Some(name) if name == SELF_NAME));
    found.sort();
    found.dedup();
    found
}

#[test]
fn retired_engine_handler_words_do_not_come_back() {
    let files = sources();
    assert!(
        files.len() >= 200,
        "見たファイルが {} 件しかない。走査のルートが変わったなら `sources` を直すこと",
        files.len()
    );

    let root = repo_root();
    let mut offenders = Vec::new();
    for path in &files {
        let text = fs::read_to_string(path).unwrap_or_default();
        for (number, line) in text.lines().enumerate() {
            for word in RETIRED {
                if line.contains(word) {
                    offenders.push(format!(
                        "{}:{}  `{word}`",
                        path.strip_prefix(&root).unwrap_or(path).display(),
                        number + 1
                    ));
                }
            }
        }
    }

    assert!(
        offenders.is_empty(),
        "手放したエンジンの持ち方の綴りが残っている。今の仕組み（`engine/child.rs`）で\n\
         書き直すこと:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_retired_words_are_what_the_old_docs_used() {
    let old_line = "`usi` の `UsiEngineHandler::kill` はシグナルの前に `quit` を書く";
    assert!(RETIRED.iter().any(|word| old_line.contains(word)));
    let current_line = "`EngineChild::kill_and_wait` はプロセスグループへシグナルを送る";
    assert!(!RETIRED.iter().any(|word| current_line.contains(word)));
    assert!(RETIRED
        .iter()
        .any(|word| "（`protocol.rs` の `KILL_TIMEOUT`）".contains(word)));
    assert!(!RETIRED
        .iter()
        .any(|word| "（`engine/child.rs` の `KILL_TIMEOUT`）".contains(word)));
}
