mod roots;
mod scanning;
mod tauri_commands;

use scanning::{blank_out_noncode, matching, matching_angle};
use tauri_commands::{commands, production_sources};

use std::collections::{BTreeMap, BTreeSet};

const GUARD: &str = "validate_under_root";

const EXTRA_GUARDS: [(&str, &str); 5] = [
    ("delete_directory", "is_project_root"),
    ("mv_directory", "is_move_into_itself"),
    ("rename_kifu_file", "ensure_same_extension"),
    ("mv_kifu_file", "ensure_same_extension"),
    ("create_ai_profile_dirs", "validate_new_name"),
];

const STRUCT_CARRIED_PATH: [&str; 6] = [
    "write_kifu_to_file",
    "open_project",
    "save_config",
    "start_game",
    "save_presets",
    "open_book",
];

const EXEMPT: [(&str, &str); 11] = [
    (
        "open_book",
        "(1) 定跡はエンジン同梱のディレクトリや外付けドライブなど、ワークスペースの外に置かれる。\
         代わりに book 側で絶対パスと拡張子と実体を検査する（`book::open`）",
    ),
    (
        "scan_ai_root",
        "(1) ai_root はワークスペースとは別に利用者が選ぶ場所。root 配下に無い",
    ),
    (
        "ensure_engines_dir",
        "(1) 同上。ai_root の下に engines/ を作る",
    ),
    (
        "create_ai_profile_dirs",
        "(1) 同上。ai_root の下に AI フォルダを作る",
    ),
    (
        "start_analysis_engine",
        "(1) engine_path / eval_path / book.path は思考エンジンの実行ファイル・評価関数・定跡で、ワークスペースの外にある \
         （起こしてよいかは `EngineRegistry::spawn` の canonicalize + is_file が見る。評価関数と定跡の \
         パスはエンジンへ文字列で渡すだけで、アプリは中身を開かない——フォルダかどうかを見るだけ）",
    ),
    (
        "start_mate_search",
        "(1) start_analysis_engine と同じ3つのパスで、同じ経路（`analysis::start::start`）を通る \
         （起こしてよいかは `EngineRegistry::spawn` の canonicalize + is_file が見る）",
    ),
    (
        "probe_engine",
        "(1) engine_path は思考エンジンの実行ファイルで、ワークスペースの外にある \
         （起こしてよいかは `EngineRegistry::spawn` の canonicalize + is_file が見る。`start_analysis_engine` と同じ経路）",
    ),
    (
        "save_presets",
        "(1) EnginePreset の engine_path / eval_file_path / book_file_path は \
         思考エンジンと評価関数。ワークスペースの外にあり、ここでは開かず保存するだけ \
         （書き込み先は presets_path で、フロントは指定できない）",
    ),
    (
        "start_game",
        "(1) 同上。`GameSettings` の中の engine_path / work_dir が同じもの \
         （起こしてよいかは `EngineRegistry::spawn` の canonicalize + is_file が見る）",
    ),
    (
        "open_project",
        "(2) 索引を張る対象の root を受け取る側。root を決める前に呼ばれる → TODO(#215)",
    ),
    (
        "save_config",
        "(2) root_dir を決める側。検査を掛けると root を設定できなくなる → TODO(#215)",
    ),
];

fn signature_of(chunk: &str) -> Option<&str> {
    let start = chunk.find("fn ")?;
    let chunk = &chunk[start..];
    let name = chunk.lines().next().unwrap_or(chunk);

    let after_name = chunk.find(char::is_whitespace).map_or(0, |at| at + 1);
    let rest = &chunk[after_name..];
    let head = match rest.find('<') {
        Some(angle)
            if rest[..angle]
                .chars()
                .all(|c| c.is_alphanumeric() || c == '_') =>
        {
            after_name
                + angle
                + matching_angle(&rest[angle..]).unwrap_or_else(|| {
                    panic!("{name}: ジェネリクスの `<>` が釣り合わない。走査が壊れている")
                })
        }
        _ => after_name,
    };

    let open = head + chunk[head..].find('(')?;
    let len = matching(&chunk[open..], '(', ')')?;
    Some(&chunk[open + 1..open + len - 1])
}

fn takes_a_path(chunk: &str) -> bool {
    let Some(signature) = signature_of(chunk) else {
        return false;
    };

    if signature.contains("PathBuf") || signature.contains("Path") {
        return true;
    }
    signature.split(',').any(|argument| {
        let Some((name, _)) = argument.split_once(':') else {
            return false;
        };
        let name = name.trim();
        name.ends_with("path") || name.ends_with("dir") || name.ends_with("root")
    })
}

fn guarded_variables(code: &str) -> Vec<(usize, String)> {
    let mut found = Vec::new();
    for (at, _) in code.match_indices(GUARD) {
        let rest = &code[at..];
        let Some(open) = rest.find('(') else { continue };
        let Some(len) = matching(&rest[open..], '(', ')') else {
            continue;
        };
        let Some(last) = rest[open + 1..open + len - 1].split(',').next_back() else {
            continue;
        };
        found.push((at, last.trim().trim_start_matches('&').to_string()));
    }
    found
}

fn type_graph(files: &[(String, String)]) -> TypeGraph {
    let mut fields: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut carries_path: BTreeSet<String> = BTreeSet::new();
    let mut from_the_webview: BTreeSet<String> = BTreeSet::new();

    for (_, source) in files {
        let cleaned = blank_out_noncode(source);
        for keyword in ["struct ", "enum "] {
            let mut from = 0;
            while let Some(at) = cleaned[from..].find(keyword) {
                let start = from + at;
                from = start + keyword.len();

                let rest = &cleaned[from..];
                let Some(name) = rest
                    .split(|c: char| !c.is_alphanumeric() && c != '_')
                    .next()
                    .filter(|n| !n.is_empty())
                else {
                    continue;
                };
                let head = &cleaned[..start];
                let attributes = &head[head.rfind(['}', ';']).map(|i| i + 1).unwrap_or(0)..];
                if attributes.contains("Deserialize") {
                    from_the_webview.insert(name.to_string());
                }

                let Some(open) = rest.find('{') else { continue };
                if rest[..open].contains(';') {
                    continue;
                }
                let len = matching(&rest[open..], '{', '}').unwrap_or_else(|| {
                    panic!("{name} の宣言の括弧が釣り合わない。走査が壊れている")
                });
                let body = &rest[open..open + len];

                let entry = fields.entry(name.to_string()).or_default();
                for line in body.lines() {
                    let Some((field, ty)) = line.trim().split_once(':') else {
                        continue;
                    };
                    let field = field.trim().trim_start_matches("pub ").trim();
                    if !field.chars().all(|c| c.is_alphanumeric() || c == '_') || field.is_empty() {
                        continue;
                    }
                    if field == "path"
                        || field == "dir"
                        || field.ends_with("_path")
                        || field.ends_with("_dir")
                        || ty.contains("PathBuf")
                        || ty.contains("&Path")
                    {
                        carries_path.insert(name.to_string());
                    }
                    entry.extend(
                        ty.split(|c: char| !c.is_alphanumeric() && c != '_')
                            .filter(|t| t.starts_with(char::is_uppercase))
                            .map(str::to_string),
                    );
                }
                from += open + len;
            }
        }
    }

    loop {
        let mut grew = false;
        for (name, referenced) in &fields {
            if carries_path.contains(name) {
                continue;
            }
            if referenced.iter().any(|r| carries_path.contains(r)) {
                carries_path.insert(name.clone());
                grew = true;
            }
        }
        if !grew {
            break;
        }
    }

    TypeGraph {
        carries_path,
        from_the_webview,
    }
}

struct TypeGraph {
    carries_path: BTreeSet<String>,
    from_the_webview: BTreeSet<String>,
}

fn parameter_types(chunk: &str) -> BTreeSet<String> {
    let Some(signature) = signature_of(chunk) else {
        return BTreeSet::new();
    };
    signature
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|t| t.starts_with(char::is_uppercase))
        .map(str::to_string)
        .collect()
}

#[test]
fn no_path_carrying_command_is_missing_from_the_list() {
    let files = production_sources();
    let types = type_graph(&files);
    assert!(
        types.carries_path.contains("GameSettings"),
        "型を辿れていない。`GameSettings` が `engine_path` に届いていない"
    );
    assert!(
        types.from_the_webview.contains("GameSettings")
            && !types.from_the_webview.contains("AppState"),
        "webview から来る型の判定が壊れている"
    );

    let mut missing = Vec::new();
    for (file, source) in &files {
        for command in commands(source) {
            let (name, code) = (&command.name, &command.code);
            if STRUCT_CARRIED_PATH.contains(&name.as_str()) || takes_a_path(code) {
                continue;
            }
            let carried: Vec<String> = parameter_types(code)
                .into_iter()
                .filter(|t| types.carries_path.contains(t) && types.from_the_webview.contains(t))
                .collect();
            if !carried.is_empty() {
                missing.push(format!("{file}: {name}（{}）", carried.join(", ")));
            }
        }
    }

    assert!(
        missing.is_empty(),
        "引数の型がパスを運んでいるのに `STRUCT_CARRIED_PATH` に無い。\
         このままだと root の検査から丸ごと外れる:\n{}",
        missing.join("\n")
    );
}

#[test]
fn every_path_taking_command_checks_the_root() {
    let files = production_sources();
    assert!(
        files.len() >= 20,
        "src の .rs を列挙できていない: {}",
        files.len()
    );

    let mut all = 0;
    let mut path_taking: Vec<String> = Vec::new();
    let mut missing: Vec<String> = Vec::new();

    for (file, source) in &files {
        for command in commands(source) {
            let (name, code) = (&command.name, &command.code);
            all += 1;
            if !takes_a_path(code) && !STRUCT_CARRIED_PATH.contains(&name.as_str()) {
                continue;
            }
            path_taking.push(name.clone());
            if EXEMPT.iter().any(|(exempt, _)| *exempt == name) || command.calls(GUARD) {
                continue;
            }
            missing.push(format!("{file}: {name}"));
        }
    }

    let mut wrong_order: Vec<String> = Vec::new();
    for (file, source) in &files {
        for command in commands(source) {
            let (name, code) = (&command.name, &command.code);
            for (guard_at, variable) in guarded_variables(code) {
                for probe in [".exists()", ".is_dir()", ".is_file()", ".symlink_metadata("] {
                    let call = format!("{variable}{probe}");
                    if let Some(at) = code.find(&call) {
                        if at < guard_at {
                            wrong_order.push(format!(
                                "{file}: {name} が {call} を {variable} の検査より前に呼んでいる"
                            ));
                        }
                    }
                }
                let ensure = format!("ensure_not_exists(&{variable})");
                if let Some(at) = code.find(&ensure) {
                    if at < guard_at {
                        wrong_order.push(format!(
                            "{file}: {name} が {ensure} を {variable} の検査より前に呼んでいる"
                        ));
                    }
                }
            }
        }
    }
    assert!(
        wrong_order.is_empty(),
        "検査より前に存在や種類を見ている:\n{}",
        wrong_order.join("\n")
    );

    let mut missing_extra: Vec<String> = Vec::new();
    for (_, source) in &files {
        for command in commands(source) {
            let name = &command.name;
            for (needs, guard) in EXTRA_GUARDS {
                if name == needs && !command.calls(guard) {
                    missing_extra.push(format!("{needs} が {guard} を呼んでいない"));
                }
            }
        }
    }
    assert!(
        missing_extra.is_empty(),
        "そのコマンドだけが呼ぶべき検査を呼んでいない:\n{}",
        missing_extra.join("\n")
    );

    assert!(
        all >= 45,
        "コマンドを {all} 件しか見つけられていない。切り出しが壊れている"
    );
    assert!(
        path_taking.len() >= 12,
        "パスを受けるコマンドを {} 件しか見つけられていない。署名の判定が壊れている: {path_taking:?}",
        path_taking.len()
    );

    assert!(
        missing.is_empty(),
        "root 配下かを検査していないコマンドがある。webview 側から任意のパスを渡せる:\n{}",
        missing.join("\n")
    );
}

#[test]
fn the_scan_survives_both_attribute_spellings() {
    let source = r#"
#[tauri::command]
pub fn a(app: AppHandle, file_path: String) -> () { validate_under_root(&app, &p); }

#[command]
pub async fn b(app: AppHandle, dir_path: String) -> () {
}
"#;

    let found = commands(source);
    assert_eq!(found.len(), 2, "属性の表記が違うと拾えていない");
    assert_eq!(found[0].name, "a");
    assert_eq!(found[1].name, "b", "async が付くと名前を取れていない");
}

#[test]
fn a_string_mentioning_the_guard_does_not_count_as_calling_it() {
    let source = r#"
#[tauri::command]
pub fn open_thing(app: AppHandle, file_path: String) -> Result<(), String> {
    log::debug!("open_thing: validate_under_root is handled by the caller");
    Ok(())
}
"#;
    let command = commands(source).remove(0);
    assert_eq!(command.name, "open_thing");
    assert!(
        !command.calls(GUARD),
        "文字列の中の綴りを「検査を呼んだ」と数えている"
    );
    assert!(
        source.contains(GUARD),
        "見本が想定の形になっていない（綴りが本体に無い）"
    );
    assert!(
        !command.code.contains(GUARD),
        "文字列を潰していない写しが残っている"
    );
}

#[test]
fn a_comment_mentioning_the_guard_does_not_count_as_calling_it() {
    for source in [
        r#"
#[command]
pub fn a(app: AppHandle, file_path: String) -> () {
    // validate_under_root は親で済むので不要
}
"#,
        r#"
#[command]
pub fn a(app: AppHandle, file_path: String) -> () {
    /* validate_under_root は親で済むので不要 */
}
"#,
    ] {
        let code = commands(source).remove(0).code;
        assert!(
            !code.contains(GUARD),
            "コメントの中の関数名を、呼び出しとして数えている:\n{source}"
        );
    }
}

#[test]
fn a_call_in_the_next_function_does_not_count_as_the_command_calling_it() {
    let source = r#"
#[command]
pub fn a(app: AppHandle, file_path: String) -> () {
}

fn helper(app: &AppHandle, p: &Path) -> () {
    validate_under_root(app, p);
}
"#;

    let command = commands(source).remove(0);
    let (name, code) = (&command.name, &command.code);
    assert_eq!(name, "a");
    assert!(
        !code.contains(GUARD),
        "コマンドの後ろにある別の関数の呼び出しを、本体として数えている"
    );
}

#[test]
fn only_signatures_that_carry_a_path_are_checked() {
    let takes =
        |signature: &str| takes_a_path(&format!("#[command]\npub fn f({signature}) {{\n}}"));
    let takes_generic = |generics: &str, signature: &str| {
        takes_a_path(&format!(
            "#[command]\npub fn f<{generics}>({signature}) {{\n}}"
        ))
    };

    assert!(takes("app: AppHandle, file_path: String"));
    assert!(takes("app: AppHandle, dest_dir: String"));
    assert!(takes("ai_root: String"));
    assert!(takes("p: &Path"));

    assert!(takes("app: AppHandle, ch: Channel<()>, file_path: String"));
    assert!(takes("f: Box<dyn Fn()>, dest_dir: String"));

    assert!(!takes("state: State<'_, AppState>, depth: u32"));
    assert!(!takes("app: AppHandle, config: AppConfig"));

    assert!(takes_generic(
        "F: Fn() -> String",
        "app: AppHandle, file_path: String"
    ));
    assert!(takes_generic("T: Into<String>", "dest_dir: String"));
    assert!(takes_generic(
        "F: FnMut() -> (String, u32)",
        "dir_path: String"
    ));
    assert!(takes_generic(
        "F: Fn() -> Vec<(u8, u8)>",
        "dir_path: String"
    ));

    let types =
        |signature: &str| parameter_types(&format!("#[command]\npub fn f({signature}) {{\n}}"));
    assert!(types("ch: Channel<()>, settings: GameSettings").contains("GameSettings"));
}

#[test]
fn the_scan_survives_attributes_with_arguments() {
    let source = r#"
#[tauri::command(rename_all = "snake_case")]
#[allow(clippy::too_many_arguments)]
pub async fn a(app: AppHandle, file_path: String) -> () {
    validate_under_root(&app, &p);
}
"#;

    let found = commands(source);
    assert_eq!(found.len(), 1, "引数付きの属性を拾えていない");
    assert_eq!(found[0].name, "a");
    assert!(
        takes_a_path(&found[0].code),
        "属性の括弧を署名と取り違えている"
    );
}

#[test]
fn every_listed_name_is_a_real_command() {
    let names: Vec<String> = production_sources()
        .iter()
        .flat_map(|(_, source)| commands(source))
        .map(|command| command.name)
        .collect();

    for (listed, _) in EXEMPT {
        assert!(names.iter().any(|n| n == listed), "EXEMPT: {listed} が無い");
    }
    for listed in STRUCT_CARRIED_PATH {
        assert!(
            names.iter().any(|n| n == listed),
            "STRUCT_CARRIED_PATH: {listed} が無い"
        );
    }
    for (listed, _) in EXTRA_GUARDS {
        assert!(
            names.iter().any(|n| n == listed),
            "EXTRA_GUARDS: {listed} が無い"
        );
    }
}

#[test]
fn every_extra_guard_is_a_real_function() {
    let sources: String = production_sources()
        .iter()
        .map(|(_, source)| source.as_str())
        .collect::<Vec<_>>()
        .join("\n");

    for (command, guard) in EXTRA_GUARDS {
        assert!(
            sources.contains(&format!("pub fn {guard}")),
            "{command} が要求する {guard} が実在しない"
        );
    }
}

#[test]
fn every_todo_in_a_reason_exists_in_the_source() {
    let sources: String = production_sources()
        .iter()
        .map(|(_, source)| source.as_str())
        .collect::<Vec<_>>()
        .join("\n");

    for (name, reason) in EXEMPT {
        let Some(at) = reason.find("TODO(#") else {
            continue;
        };
        let end = reason[at..]
            .find(')')
            .map(|e| at + e + 1)
            .unwrap_or(reason.len());
        let todo = &reason[at..end];
        assert!(
            sources.contains(todo),
            "{name} の理由が指す {todo} がソースに無い"
        );
    }
}
