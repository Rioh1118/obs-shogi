//! ファイルを読み書きするコマンドのうち、遅くなりうるものが `async` であること。
//!
//! Tauri は `async` でないコマンドをメインスレッドで走らせ、その間ウィンドウの操作が止まる
//! （<https://v2.tauri.app/develop/calling-rust/#async-commands>）。

mod roots;
mod scanning;

use regex::Regex;
use scanning::production_code_of;
use std::fs;

/// 遅くなりうるコマンドと、その置き場（根からの相対パス）と、遅くなる理由
const SLOW_FILE_COMMANDS: [(&str, &str, &str); 5] = [
    (
        "src/ai_library/commands.rs",
        "scan_ai_root",
        "engines/ の各ファイルを開く。AI フォルダはネットワークボリュームにありうる",
    ),
    (
        "src/ai_library/commands.rs",
        "create_ai_profile_dirs",
        "AI フォルダはネットワークボリュームにありうる",
    ),
    (
        "src/ai_library/commands.rs",
        "ensure_engines_dir",
        "AI フォルダはネットワークボリュームにありうる",
    ),
    (
        "crates/settings/src/commands.rs",
        "load_presets",
        "プリセットが500件あると、読み込みに数十 ms かかる",
    ),
    (
        "crates/settings/src/commands.rs",
        "save_presets",
        "プリセットが500件あると、保存1回でファイル全体を読み直して書き直す",
    ),
];

#[test]
fn slow_file_commands_do_not_run_on_the_main_thread() {
    let root = roots::production_roots()[0]
        .parent()
        .expect("src の親")
        .to_path_buf();
    for (file, command, why) in SLOW_FILE_COMMANDS {
        let path = root.join(file);
        let source = fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("{} を読めない: {e}", path.display()));
        let code = production_code_of(&source, &path);
        let declared =
            Regex::new(&format!(r"\bpub\s+(async\s+)?fn\s+{command}\b")).expect("正規表現");
        let found = declared.captures(&code).unwrap_or_else(|| {
            panic!("{file} に `{command}` が無い。消したならこの表からも消すこと")
        });
        assert!(
            found.get(1).is_some(),
            "`{command}` が `async` でない。メインスレッドで走り、その間ウィンドウが止まる（{why}）"
        );
    }
}
