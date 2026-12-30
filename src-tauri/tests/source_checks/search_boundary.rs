use crate::module_order::ModuleOrder;

const SEARCH: ModuleOrder = ModuleOrder {
    parent: "search",
    order: &[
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
    ],
    test_files: &["tests.rs", "fixtures.rs", "hits_golden.rs"],
};

#[test]
fn search_modules_only_use_the_ones_before_them() {
    SEARCH.assert_followed();
}

#[test]
fn only_the_entrances_of_the_search_use_tauri() {
    assert_eq!(
        SEARCH.users_of_tauri(),
        ["commands", "tauri_host"].map(String::from).into()
    );
}

#[test]
fn search_sends_events_only_through_the_logging_host() {
    let emitters: Vec<String> = SEARCH
        .sources()
        .into_iter()
        .filter(|source| source.without_literals().contains("Emitter"))
        .map(|source| source.module)
        .collect();
    assert_eq!(
        emitters,
        ["tauri_host"],
        "発行に失敗したことをログに出力しない経路がある"
    );
}

#[test]
fn no_search_command_returns_a_bare_string_error() {
    let commands: String = SEARCH
        .sources()
        .into_iter()
        .filter(|source| source.module == "commands")
        .map(|source| source.without_literals())
        .collect();
    assert_eq!(commands.matches("#[tauri::command]").count(), 3);
    assert_eq!(
        commands.matches(", String>").count(),
        0,
        "`ScreenMessage` ではない文を画面に返している"
    );
}
