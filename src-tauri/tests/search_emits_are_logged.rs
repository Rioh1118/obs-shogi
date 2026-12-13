//! 検索と索引が画面へ送るイベントは、`search::emit::emit` を通す。
//!
//! `app.emit(..)` を直に呼ぶと、送れなかった回の戻りを捨てる書き方（`let _ =`）がまた増える。
//! 送れなかったことがログに残らないと、警告を作らなかったのか届かなかったのかを切り分けられない。
//! **0 で固定する。** 直に呼びたいなら、`emit.rs` を直すこと。

mod scanning;

use scanning::{blank_out_noncode, production_code_of};

use std::fs;
use std::path::{Path, PathBuf};

const SEARCH_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/search");
/// 直に送ってよい唯一のファイル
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

/// コードの中で画面へ直に送れる行の番号。文字列とコメントの中は数えない。
///
/// 送る形（`.emit(` / `.emit_to(` / `Emitter::emit(&app, …)`）によらず捕まえるため、`Emitter` という名前も見る。
/// どの形で送るにも、トレイトを名指しして `use` するか呼ぶ必要がある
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

/// 述語そのものを、文字列を直に食わせてテストする。現物で違反0だけでは、述語が壊れても緑になる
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
