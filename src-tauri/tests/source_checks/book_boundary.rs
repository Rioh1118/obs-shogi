use crate::module_order::ModuleOrder;
use crate::scanning::matching;

const BOOK: ModuleOrder = ModuleOrder {
    parent: "book",
    order: &[
        "text",
        "types",
        "error",
        "sfen",
        "yaneuraou_db",
        "yaneuraou_ybb",
        "contents",
        "open",
        "state",
        "walk",
        "commands",
    ],
    test_files: &["tests.rs", "fixtures.rs", "golden.rs"],
};

fn commands() -> String {
    let source = BOOK
        .sources()
        .into_iter()
        .find(|source| source.module == "commands")
        .expect("`commands.rs` がない");
    source.code
}

/// `code` の中の `call` の呼び出しを、引数の終わりの括弧まで含めて返す。
fn calls<'a>(code: &'a str, call: &str) -> Vec<&'a str> {
    code.match_indices(call)
        .map(|(at, _)| {
            let open = at + code[at..].find('(').expect("呼び出しに括弧がない");
            let length = matching(&code[open..], '(', ')').expect("括弧が対応していない");
            &code[at..=open + length]
        })
        .collect()
}

/// `truncate_path` で変換しないパス、または `excerpt` で変換しない局面の文字列を出力しているログの行かどうかを返す。
fn logs_raw_input(call: &str) -> bool {
    let paths = calls(call, "truncate_path(");
    let rest = paths
        .iter()
        .chain(&calls(call, "excerpt("))
        .fold(call.to_string(), |rest, part| rest.replace(part, ""));
    let sfen_is_a_value = rest.match_indices("sfen").any(|(at, word)| {
        rest[..at].ends_with(['.', '{', ' ', '&', '(', '\n'])
            && rest[at + word.len()..].starts_with([',', ')', '}', '\n', ':', '.'])
    });
    call.matches("path={").count() > paths.len()
        || ["input.path", "info.path", " path,"]
            .iter()
            .any(|raw| rest.contains(raw))
        || sfen_is_a_value
}

#[test]
fn book_modules_only_use_the_ones_before_them() {
    BOOK.assert_followed();
}

#[test]
fn only_the_entrance_of_the_book_uses_tauri() {
    assert_eq!(BOOK.users_of_tauri(), ["commands"].map(String::from).into());
}

#[test]
fn the_entrance_touches_a_book_only_on_a_blocking_thread() {
    let code = commands();
    for call in ["open_at(", "drop("] {
        let blocking = format!("spawn_blocking(move || {call}");
        assert_eq!(code.matches(&blocking).count(), 1, "`{call}`");
        assert_eq!(
            code.matches(call).count(),
            1,
            "`{call}` が、非同期の処理のスレッドで実行される"
        );
    }
    assert_eq!(
        code.matches("state.get(").count(),
        1,
        "開いている定跡は `with_book` だけで取得すること。最後の参照の破棄は、展開した定跡の全体を解放する"
    );
    for copy in ["Arc::clone(", "book.clone()"] {
        assert!(
            !code.contains(copy),
            "定跡の参照を複製すると、非同期の処理のスレッドで最後の参照を破棄する可能性がある: `{copy}`"
        );
    }
}

#[test]
fn every_failure_of_a_book_command_is_logged_under_its_own_name() {
    let code = commands();
    let mut logged = 0;
    for command in code.split("#[tauri::command]").skip(1) {
        let head = command.split('{').next().unwrap_or_default();
        if !head.contains("Result<") {
            continue;
        }
        let name = head
            .split("fn ")
            .nth(1)
            .and_then(|rest| rest.split('(').next());
        let name = name.expect("コマンドの名前を読み取れない");
        assert!(
            command.contains(&format!("logged(\"{name}\"")),
            "`{name}` の失敗がログに残らない"
        );
        logged += 1;
    }
    assert_eq!(logged, 4);
}

#[test]
fn a_log_line_never_carries_a_raw_path_or_position() {
    let mut scanned = 0;
    for source in BOOK.sources() {
        for call in calls(&source.code, "log::") {
            scanned += 1;
            assert!(
                !logs_raw_input(call),
                "{}: ログに出力するパスは `truncate_path`、局面の文字列は `excerpt` で変換すること:\n{call}",
                source.path.display()
            );
        }
    }
    assert!(scanned >= 7, "ログの行を {scanned} 件しか読み取れていない");
}

#[test]
fn raw_input_in_a_log_line_is_caught() {
    let code =
        "log::info!(\n    \"path={}\",\n    input.path\n);\nlet _ = truncate_path(&input.path);";
    assert!(logs_raw_input(calls(code, "log::")[0]));
    for raw in [
        "log::info!(\"開いた {}\", book.info.path)",
        "log::info!(\"path={} {}\", truncate_path(&input.path), input.path)",
        "log::info!(\"検索した {}\", input.sfen)",
        "log::info!(\"検索した sfen={sfen}\")",
        "log::info!(\"検索した sfen={}\", sfen)",
        "log::info!(\n    \"検索した sfen={}\",\n    &sfen,\n)",
    ] {
        assert!(logs_raw_input(raw), "{raw}");
    }
    for shortened in [
        "log::info!(\"path={}\", truncate_path(&input.path))",
        "log::info!(\"検索した sfen={}\", excerpt(&position.sfen))",
    ] {
        assert!(!logs_raw_input(shortened), "{shortened}");
    }
}
