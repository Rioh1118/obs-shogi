//! Tauri のコマンドが、メインスレッドで走らないこと。
//!
//! Tauri は `async` でないコマンドをメインスレッドで走らせ、その間ウィンドウの操作が止まる
//! （<https://v2.tauri.app/develop/calling-rust/#async-commands>）。
//!
//! **既定は「外す」。** 本番のソースの `#[command]` を全部数え、`async fn` でも
//! `#[tauri::command(async)]` でもないものは、下の2つの表のどちらかに載っていなければ落ちる。
//! 遅くなりうるものを人が表へ足す形にすると、足し忘れたコマンドが緑のまま通る。

mod roots;
mod scanning;
mod tauri_commands;

use tauri_commands::{commands, production_sources};

/// メインスレッドで走らせてよいコマンドと、その理由。
const ON_THE_MAIN_THREAD: [(&str, &str); 8] = [
    (
        "update_app_menu",
        "メニューの項目を書き換えるだけで、ファイルもプロセスも触らない",
    ),
    ("get_book_info", "開いている定跡のメモリを読むだけ"),
    ("list_books", "開いている定跡のメモリを読むだけ"),
    (
        "save_config",
        "設定の書き込みを届いた順に1本ずつ通すため。`atomic_write` の一時ファイルは書き先ごとに1つで、2本並ぶと中身が混ざる",
    ),
    (
        "backup_broken_config",
        "`save_config` の直前に呼ぶ。`save_config` と同じ順で通す",
    ),
    (
        "load_keybindings",
        "画面がフォーカスのたびに読み直し、その読み込みを保存と並べていない。届いた順に返さないと、保存の前の中身が後から返る",
    ),
    (
        "save_keybindings",
        "`save_config` と同じ。画面の側が書き込みを並べていない",
    ),
    (
        "save_updater_state",
        "`save_config` と同じ。画面の側が書き込みを並べていない",
    ),
];

/// まだメインスレッドで走っているコマンド。**減らす向きにだけ動かす。** ここへ足さない。
const NOT_YET_MOVED: [&str; 12] = [
    "save_study_positions",
    "create_directory",
    "delete_directory",
    "delete_file",
    "create_kifu_file",
    "import_kifu_file",
    "read_file",
    "save_kifu_file",
    "mv_directory",
    "mv_kifu_file",
    "rename_directory",
    "rename_kifu_file",
];

fn runs_off_the_main_thread(code: &str) -> bool {
    let head = &code[..code.find('{').unwrap_or(code.len())];
    head.contains("async fn") || head.contains("command(async")
}

fn listed(name: &str) -> bool {
    ON_THE_MAIN_THREAD.iter().any(|(listed, _)| *listed == name) || NOT_YET_MOVED.contains(&name)
}

#[test]
fn commands_do_not_run_on_the_main_thread() {
    let mut on_the_main_thread = Vec::new();
    for (path, source) in production_sources() {
        for command in commands(&source) {
            if !runs_off_the_main_thread(&command.code) && !listed(&command.name) {
                on_the_main_thread.push(format!("{} ({path})", command.name));
            }
        }
    }
    assert!(
        on_the_main_thread.is_empty(),
        "メインスレッドで走るコマンドがある。走る間ウィンドウが止まる。\
         `async fn` にして中身を `spawn_blocking` へ移すか、止まらない理由を ON_THE_MAIN_THREAD に書くこと: {on_the_main_thread:?}"
    );
}

/// 表に書いた名前が今もメインスレッドで走っていること。外したのに残すと、表が嘘をつく
#[test]
fn every_listed_command_still_runs_on_the_main_thread() {
    let sync: Vec<String> = production_sources()
        .iter()
        .flat_map(|(_, source)| commands(source))
        .filter(|command| !runs_off_the_main_thread(&command.code))
        .map(|command| command.name)
        .collect();
    let names = ON_THE_MAIN_THREAD
        .iter()
        .map(|(name, _)| *name)
        .chain(NOT_YET_MOVED);
    for name in names {
        assert!(
            sync.iter().any(|s| s == name),
            "`{name}` は表にあるが、もうメインスレッドで走っていない（か、無い）。表から消すこと"
        );
    }
}

#[test]
fn the_scan_tells_async_commands_apart() {
    let source = r#"
#[tauri::command]
pub async fn a() {}

#[tauri::command(async)]
pub fn b() {}

#[command]
pub fn c<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let _ = async_thing();
}
"#;
    let found: Vec<(String, bool)> = commands(source)
        .into_iter()
        .map(|c| (c.name, runs_off_the_main_thread(&c.code)))
        .collect();
    assert_eq!(
        found,
        [
            ("a".to_string(), true),
            ("b".to_string(), true),
            ("c".to_string(), false)
        ],
        "本体の中の `async` を署名のものと取り違えている"
    );
}
