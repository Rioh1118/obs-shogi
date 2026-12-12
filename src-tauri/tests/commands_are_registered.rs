mod roots;
mod scanning;

use regex::Regex;
use scanning::{blank_out_comments, production_code_of};
use std::collections::BTreeSet;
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
    found
}

fn declared_commands() -> BTreeSet<String> {
    let attribute = Regex::new(r"(?m)^\s*#\[(?:tauri::)?command(?:\([^)]*\))?\]").unwrap();
    let function = Regex::new(r"\bfn\s+(\w+)").unwrap();
    roots::production_roots()
        .iter()
        .flat_map(|root| rust_files(root))
        .flat_map(|path| {
            let code = production_code_of(&fs::read_to_string(&path).unwrap_or_default(), &path);
            attribute
                .find_iter(&code)
                .filter_map(|m| function.captures(&code[m.end()..]))
                .map(|c| c[1].to_string())
                .collect::<Vec<_>>()
        })
        .collect()
}

fn registered_commands() -> BTreeSet<String> {
    let lib = roots::production_roots()[0].join("lib.rs");
    let source = blank_out_comments(&fs::read_to_string(&lib).unwrap_or_default());
    // 1つの OS でだけ置くコマンドは `#[cfg(...)]` を前に付ける。属性を消してから、リストの終わり（`])`）までを読む。
    // 属性の `]` で読み終えると、その後ろのコマンドを全部取りこぼす
    let attributes = Regex::new(r"#\[[^\]]*\]").unwrap();
    let source = attributes.replace_all(&source, "");
    let list = Regex::new(r"(?s)generate_handler!\[(.*?)\]\s*\)").unwrap();
    let body = list
        .captures(&source)
        .unwrap_or_else(|| panic!("{} に generate_handler! が無い", lib.display()))[1]
        .to_string();
    Regex::new(r"[\w:]+")
        .unwrap()
        .find_iter(&body)
        .map(|m| {
            m.as_str()
                .rsplit("::")
                .next()
                .unwrap_or_default()
                .to_string()
        })
        .collect()
}

#[test]
fn every_command_is_registered_and_every_registration_is_a_command() {
    let declared = declared_commands();
    let registered = registered_commands();
    assert!(
        declared.len() > 30,
        "コマンドを {} 個しか拾えていない。走査が空振りしている",
        declared.len()
    );

    let unregistered: Vec<_> = declared.difference(&registered).collect();
    assert!(
        unregistered.is_empty(),
        "`#[tauri::command]` があるのに `src/lib.rs` の `generate_handler!` に無い。ビルドは通るが、フロントの `invoke` が実行時に「コマンドが無い」で失敗する: {unregistered:?}"
    );

    let stale: Vec<_> = registered.difference(&declared).collect();
    assert!(
        stale.is_empty(),
        "`generate_handler!` に並んでいるのに `#[tauri::command]` の関数が無い。登録を消すこと: {stale:?}"
    );
}

/// 画面を見本データで撮る差し替え（`design-system/screens/mock-tauri.mjs`）が答えるコマンドの名前
fn mocked_commands() -> BTreeSet<String> {
    let mock =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../design-system/screens/mock-tauri.mjs");
    let source =
        fs::read_to_string(&mock).unwrap_or_else(|e| panic!("{} を読めない: {e}", mock.display()));
    let table = Regex::new(r"(?s)const commands = \{\n(.*?)\n  \};")
        .unwrap()
        .captures(&source)
        .unwrap_or_else(|| panic!("{} に `const commands = {{` が無い", mock.display()))[1]
        .to_string();
    Regex::new(r"(?m)^    ([a-z_]+):")
        .unwrap()
        .captures_iter(&table)
        .map(|c| c[1].to_string())
        .collect()
}

/// 消したコマンドに差し替えが答え続けると、画面はそのコマンドを呼ばなくなっているので、
/// 見本データの撮影が黙って空の画面を撮る（検討の候補手が「候補手なし」になる）。`--strict` はそれを崩れと数えない
#[test]
fn the_screen_mock_answers_only_registered_commands() {
    let mocked = mocked_commands();
    assert!(
        mocked.len() > 20,
        "差し替えのコマンドを {} 個しか拾えていない。走査が空振りしている",
        mocked.len()
    );
    let registered = registered_commands();
    let gone: Vec<_> = mocked.difference(&registered).collect();
    assert!(
        gone.is_empty(),
        "画面の撮影の差し替えが、登録されていないコマンドに答えている。今の名前へ移すこと: {gone:?}"
    );
}
