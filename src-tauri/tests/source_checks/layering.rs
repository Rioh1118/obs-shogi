use crate::roots::rust_files;
use crate::scanning::{blank_out_noncode, matching, mentions_crate, strip_test_modules};

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use regex::Regex;

struct Layer {
    name: &'static str,
    decides: &'static str,
    may_use: &'static [&'static str],
    forbids: &'static [&'static str],
}

const LAYERS: &[Layer] = &[
    Layer {
        name: "launchable",
        decides: "OS がファイルをエンジンとして起動できるかどうか（起動する前に判定できる範囲）",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "ascii_path",
        decides:
            "エンジンに送るパス（Windows で ASCII 以外の文字を含む場合は、8.3 形式の短い名前）",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "eval_type",
        decides: "評価関数のファイルの先頭に記録された型",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "wire",
        decides: "フロントエンドと交換する JSON の形",
        may_use: &[],
        forbids: &["tauri", "tokio"],
    },
    Layer {
        name: "logging",
        decides: "ログに出力する文字列の長さ、制御文字の置き換え、出力の間隔",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "error",
        decides: "起動と通信の失敗の種類と、失敗を表す文",
        may_use: &[],
        forbids: &["tauri"],
    },
    Layer {
        name: "options",
        decides: "送る `setoption` の名前と値、送る値の検査",
        may_use: &["wire", "error", "logging"],
        forbids: &["tauri", "tokio"],
    },
    Layer {
        name: "option_labels",
        decides: "オプションの画面の名前（日本語）と分類",
        may_use: &["wire"],
        forbids: &["tauri", "tokio"],
    },
    Layer {
        name: "process",
        decides: "子プロセスの起動と終了、標準入出力、起動した全部のプロセスの記録",
        may_use: &["error", "logging"],
        forbids: &["tauri"],
    },
    Layer {
        name: "usi",
        decides:
            "1つのプロセスとの USI の通信の順序（状態機械 `oxshogi_usi::UsiMachine` を保持する）",
        may_use: &["process", "options", "wire", "error", "logging"],
        forbids: &["tauri"],
    },
    Layer {
        name: "engines",
        decides: "起動から `usinewgame` までの手順、待機しているプロセスの使用、待機の上限",
        may_use: &[
            "process",
            "usi",
            "options",
            "ascii_path",
            "wire",
            "error",
            "logging",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "search",
        decides: "1回の探索の開始から終了まで。候補手への集約、件数の上限、途中経過の間隔、停止",
        may_use: &["engines", "usi", "wire", "error"],
        forbids: &["tauri"],
    },
    Layer {
        name: "start_failure",
        decides: "起動の失敗を、利用者が次に実行する操作の種類に分類する",
        may_use: &["launchable", "eval_type", "wire", "error", "logging"],
        forbids: &["tauri"],
    },
    Layer {
        name: "events",
        decides: "検討と詰み探索のイベントの送信先（トレイト。実装は `commands` にある）",
        may_use: &["wire"],
        forbids: &["tauri"],
    },
    Layer {
        name: "analysis",
        decides: "検討。セッション、リクエストの順序、応答しないエンジンの扱い",
        may_use: &[
            "engines",
            "search",
            "usi",
            "process",
            "options",
            "start_failure",
            "events",
            "wire",
            "error",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "mate",
        decides: "詰み探索。結論と、使用していないエンジンの保持",
        may_use: &[
            "engines",
            "search",
            "process",
            "start_failure",
            "events",
            "wire",
            "logging",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "search_turn",
        decides: "検討と詰み探索の排他。一方を停止してから他方を開始する順序",
        may_use: &["analysis", "mate", "engines", "events", "wire", "logging"],
        forbids: &["tauri"],
    },
    Layer {
        name: "probe",
        decides: "エンジンの情報だけを取得する処理と、リクエストの順序",
        may_use: &[
            "engines",
            "options",
            "option_labels",
            "start_failure",
            "wire",
            "error",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "game::types",
        decides: "対局の操作とイベントの JSON の形と、受信した設定の検査",
        may_use: &["wire", "options", "logging"],
        forbids: &["tauri", "tokio"],
    },
    Layer {
        name: "game::clock",
        decides: "持ち時間の計算と、応答しないことの判定",
        may_use: &["game::types"],
        forbids: &["tauri", "tokio"],
    },
    Layer {
        name: "game::rules",
        decides: "対局の判定。入出力を実行しないで、実行する処理を返す",
        may_use: &["game::types", "game::clock", "wire", "logging"],
        forbids: &["tauri", "tokio"],
    },
    Layer {
        name: "game::session",
        decides: "`game::rules` が返した処理の実行と、開いている対局の一覧",
        may_use: &[
            "game::rules",
            "game::types",
            "engines",
            "search",
            "process",
            "wire",
            "error",
            "logging",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "state",
        decides: "全部の Tauri コマンドが共有する値",
        may_use: &[
            "process",
            "engines",
            "events",
            "search_turn",
            "probe",
            "game::session",
        ],
        forbids: &[],
    },
    Layer {
        name: "commands",
        decides: "Tauri コマンドの引数と、イベントの送信",
        may_use: &[
            "state",
            "analysis",
            "engines",
            "events",
            "probe",
            "game::rules",
            "game::session",
            "game::types",
            "wire",
            "logging",
        ],
        forbids: &[],
    },
];

fn layer(name: &str) -> Option<&'static Layer> {
    LAYERS.iter().find(|l| l.name == name)
}

fn engine_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/engine")
}

fn module_of(relative: &Path) -> String {
    let parts: Vec<String> = relative
        .components()
        .map(|c| {
            c.as_os_str()
                .to_string_lossy()
                .trim_end_matches(".rs")
                .to_string()
        })
        .collect();
    match parts.as_slice() {
        [dir, file, ..] if LAYERED_DIRS.contains(&dir.as_str()) => format!("{dir}::{file}"),
        [first, ..] => first.clone(),
        [] => String::new(),
    }
}

const LAYERED_DIRS: [&str; 1] = ["game"];

fn layered_dir_of(relative: &Path) -> Option<&'static str> {
    let first = relative.components().next()?.as_os_str().to_string_lossy();
    let is_file_inside = relative.components().count() >= 2;
    LAYERED_DIRS
        .iter()
        .copied()
        .find(|dir| is_file_inside && first == *dir)
}

fn layer_names(rest: &str) -> BTreeSet<String> {
    for dir in LAYERED_DIRS {
        if let Some(inner) = rest.strip_prefix(&format!("{dir}::")) {
            return imports_from(inner)
                .into_iter()
                .map(|name| format!("{dir}::{name}"))
                .collect();
        }
    }
    imports_from(rest)
}

fn leading_name(rest: &str) -> Option<String> {
    let name: String = rest
        .chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect();
    (!name.is_empty()).then_some(name)
}

fn imports_from(rest: &str) -> BTreeSet<String> {
    let mut found = BTreeSet::new();

    let Some(inner) = rest.strip_prefix('{') else {
        found.extend(leading_name(rest));
        return found;
    };

    let inner = inner.trim_end_matches([';', '}']);
    for part in inner.split(',') {
        found.extend(leading_name(part.trim()));
    }
    found
}

fn use_body(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let line = match line.strip_prefix("pub") {
        Some(rest) => match rest.strip_prefix('(') {
            Some(inner) => inner.split_once(')').map(|(_, after)| after)?.trim_start(),
            None => rest.trim_start(),
        },
        None => line,
    };
    line.strip_prefix("use ")
}

fn use_statements(source: &str) -> Vec<(String, usize)> {
    let source = &blank_out_noncode(source);
    let mut found = Vec::new();
    let mut buffer = String::new();
    let mut modules = 0usize;
    let mut nesting: Vec<bool> = Vec::new();

    for line in source.lines() {
        let line = line.trim();

        if buffer.is_empty() && use_body(line).is_none() {
            for ch in line.chars() {
                match ch {
                    '{' => {
                        let is_module = line.contains("mod ") && nesting.is_empty();
                        nesting.push(is_module);
                        if is_module {
                            modules += 1;
                        }
                    }
                    '}' if nesting.pop() == Some(true) => modules -= 1,
                    _ => {}
                }
            }
            continue;
        }

        if buffer.is_empty() {
            buffer.push_str(line);
        } else {
            buffer.push(' ');
            buffer.push_str(line);
        }
        if buffer.contains(';') {
            found.push((std::mem::take(&mut buffer), modules));
        }
    }
    found
}

fn resolve(statement: &str, branch: &str, depth: usize, within: Option<&str>) -> Resolved {
    let body = use_body(statement)
        .unwrap_or(statement)
        .trim()
        .trim_start_matches("::");
    let outside = || Some(statement.trim_end_matches(';').to_string());

    if let Some(rest) = body.strip_prefix(&format!("crate::{branch}::")) {
        return Resolved::edges(layer_names(rest));
    }
    if body.starts_with("crate::") {
        return Resolved {
            outside: outside(),
            ..Resolved::default()
        };
    }

    let mut levels = 0usize;
    let mut rest = body;
    while let Some(next) = rest.strip_prefix("super::") {
        levels += 1;
        rest = next;
    }

    if levels == 0 && !body.starts_with("self::") {
        return Resolved {
            crates: body
                .split(|c: char| !c.is_alphanumeric() && c != '_')
                .next()
                .filter(|name| !name.is_empty())
                .map(str::to_string)
                .into_iter()
                .collect(),
            ..Resolved::default()
        };
    }

    if let Some(dir) = within {
        if levels + 1 == depth {
            return Resolved::edges(
                imports_from(rest)
                    .into_iter()
                    .map(|name| format!("{dir}::{name}"))
                    .collect(),
            );
        }
    }
    match levels.cmp(&depth) {
        std::cmp::Ordering::Equal => Resolved::edges(layer_names(rest)),
        std::cmp::Ordering::Greater => Resolved {
            outside: outside(),
            ..Resolved::default()
        },
        std::cmp::Ordering::Less => Resolved::default(),
    }
}

#[derive(Default)]
struct Resolved {
    edges: BTreeSet<String>,
    outside: Option<String>,
    crates: BTreeSet<String>,
}

impl Resolved {
    fn edges(edges: BTreeSet<String>) -> Self {
        Self {
            edges,
            ..Self::default()
        }
    }
}

fn scan_file(source: &str, branch: &str, depth: usize) -> (BTreeSet<String>, Vec<String>) {
    scan_file_within(source, branch, depth, None)
}

fn scan_file_within(
    source: &str,
    branch: &str,
    depth: usize,
    within: Option<&str>,
) -> (BTreeSet<String>, Vec<String>) {
    let (edges, outside, _) = scan_file_all(source, branch, depth, within);
    (edges, outside)
}

fn scan_file_all(
    source: &str,
    branch: &str,
    depth: usize,
    within: Option<&str>,
) -> (BTreeSet<String>, Vec<String>, BTreeSet<String>) {
    let mut edges = BTreeSet::new();
    let mut outside = Vec::new();
    let mut crates = BTreeSet::new();

    for (statement, inside_modules) in use_statements(source) {
        let found = resolve(&statement, branch, depth + inside_modules, within);
        edges.extend(found.edges);
        outside.extend(found.outside);
        crates.extend(found.crates);
    }
    (edges, outside, crates)
}

fn graph() -> BTreeMap<String, BTreeSet<String>> {
    edges_of(true)
}

fn graph_with_tests() -> BTreeMap<String, BTreeSet<String>> {
    edges_of(false)
}

fn edges_of(production_only: bool) -> BTreeMap<String, BTreeSet<String>> {
    let root = engine_dir();
    let mut graph: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();

    for path in rust_files(&root) {
        let relative = path.strip_prefix(&root).unwrap_or(&path);
        let module = module_of(relative);
        if module == "mod" || module.ends_with("::mod") {
            continue;
        }
        let source = fs::read_to_string(&path).unwrap_or_default();
        let source = if production_only {
            strip_test_modules(&source, &path)
        } else {
            source
        };
        let (targets, _) = scan_file_within(
            &source,
            "engine",
            relative.components().count(),
            layered_dir_of(relative),
        );
        let edges = graph.entry(module.clone()).or_default();
        for target in targets {
            if target != module {
                edges.insert(target);
            }
        }
    }
    graph
}

#[test]
fn the_scanner_actually_walks_the_engine() {
    let graph = graph();
    assert!(
        graph.len() >= LAYERS.len(),
        "モジュールを {} 個しか拾えていない",
        graph.len()
    );
    for Layer { name, .. } in LAYERS {
        assert!(
            graph.contains_key(*name),
            "`LAYERS` に挙げた `{name}` が現物に無い。消したなら `LAYERS` からも消すこと"
        );
    }

    for (from, to) in [
        ("engines", "usi"),
        ("game::rules", "game::clock"),
        ("state", "game::session"),
    ] {
        assert!(
            graph.get(from).is_some_and(|e| e.contains(to)),
            "既知の辺 `{from} -> {to}` が取れていない。走査が空振りしている"
        );
    }
}

#[test]
fn the_scanner_splits_a_layered_dir_into_layers() {
    let (edges, _) = scan_file_within("use super::types::GameEvent;\n", "engine", 2, Some("game"));
    assert_eq!(edges, BTreeSet::from(["game::types".to_string()]));

    let (edges, _) = scan_file_within(
        "use super::super::wire::StartFailure;\n",
        "engine",
        2,
        Some("game"),
    );
    assert_eq!(edges, BTreeSet::from(["wire".to_string()]));

    let (edges, _) = scan_file(
        "use crate::engine::game::{rules::Action, types::GameEvent};\n",
        "engine",
        1,
    );
    assert_eq!(
        edges,
        BTreeSet::from(["game::rules".to_string(), "game::types".to_string()])
    );
    assert_eq!(
        module_of(Path::new("game/types.rs")),
        "game::types",
        "ディレクトリの中のファイルが層の名前にならない"
    );
    assert_eq!(module_of(Path::new("engines.rs")), "engines");
}

#[test]
fn the_scanner_reads_every_spelling_of_use() {
    let (edges, out) = scan_file("use crate::engine::state::AppState;\n", "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "素の形が取れていない"
    );
    assert!(out.is_empty());

    let source = "use crate::engine::{\n    protocol::UsiProtocol,\n    state::AppState,\n};\n";
    let (edges, _) = scan_file(source, "engine", 1);
    assert_eq!(
        edges,
        ["protocol", "state"].map(String::from).into(),
        "折り返した `use` から辺が取れていない"
    );

    let (edges, _) = scan_file(
        "use crate::engine::{types::*, logging::cmd_summary};\n",
        "engine",
        1,
    );
    assert_eq!(edges, ["logging", "types"].map(String::from).into());

    for spelling in ["pub use", "pub(crate) use", "pub(super) use"] {
        let (edges, _) = scan_file(
            &format!("{spelling} crate::engine::state::AppState;\n"),
            "engine",
            2,
        );
        assert_eq!(
            edges,
            ["state"].map(String::from).into(),
            "`{spelling}` から辺が取れていない"
        );
    }

    let (edges, _) = scan_file("use super::super::state::AppState;\n", "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "`super::super::` がレイヤの辺として取れていない"
    );

    let (edges, out) = scan_file("use super::types::Side;\n", "engine", 2);
    assert!(
        edges.is_empty(),
        "`game` の中への辺をレイヤの辺として数えている"
    );
    assert!(out.is_empty());

    let (edges, _) = scan_file("use super::protocol::UsiProtocol;\n", "engine", 1);
    assert_eq!(edges, ["protocol"].map(String::from).into());

    let (edges, out) = scan_file("use super::super::CLOSE_TIMEOUT;\n", "engine", 1);
    assert!(edges.is_empty());
    assert_eq!(
        out.len(),
        1,
        "`super` を数えすぎた形が外への参照になっていない"
    );

    let (_, out) = scan_file("use crate::file_system::open;\n", "engine", 1);
    assert_eq!(
        out.len(),
        1,
        "`crate::` の他のモジュールが外への参照になっていない"
    );

    let source = "#[cfg(test)]\nmod tests {\n    use super::super::events::RecordedEvents;\n}\n";
    let (edges, out) = scan_file(source, "engine", 2);
    assert!(
        edges.is_empty(),
        "`mod tests` の中の `super::super::` をレイヤの辺として数えている: {edges:?}"
    );
    assert!(out.is_empty(), "外への参照として数えている: {out:?}");

    let source = "#[cfg(test)]\nmod tests {\n    use super::super::super::state::AppState;\n}\n";
    let (edges, _) = scan_file(source, "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "`mod` の中からレイヤを跨ぐ形が取れていない"
    );

    let source = "// 置き場の例: `mod tests {` のような形\nuse super::registry::EngineId;\n";
    let (edges, _) = scan_file(source, "engine", 1);
    assert_eq!(
        edges,
        ["registry"].map(String::from).into(),
        "コメントの中の `mod {{` を module として数えている"
    );

    let source = "const A: &str = \"mod x {\";\nuse super::registry::EngineId;\n";
    let (edges, _) = scan_file(source, "engine", 1);
    assert_eq!(edges, ["registry"].map(String::from).into());

    let source = "fn f() {\n    use super::super::state::AppState;\n}\n";
    let (edges, _) = scan_file(source, "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "`fn` の塊を `mod` として数えている"
    );
}

#[test]
fn the_engine_does_not_reach_out_of_itself() {
    let root = engine_dir();
    let mut outside = Vec::new();

    for path in rust_files(&root) {
        let relative = path.strip_prefix(&root).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        let (_, reaching) = scan_file(&source, "engine", relative.components().count());
        for line in reaching {
            outside.push(format!("{}  {}", relative.display(), line));
        }
    }

    assert!(
        outside.is_empty(),
        "`engine/` の外を `use` している。共有したいものは `engine` の中へ下ろすこと:\n{}",
        outside.join("\n")
    );
}

const ENGINE_ENTRIES_FROM_OUTSIDE: [(&str, &str); 3] = [
    ("engine_files", "eval_type"),
    ("engine_files", "launchable"),
    ("search", "logging"),
];

#[test]
fn the_engine_is_entered_from_outside_only_where_it_is_recorded() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut found: BTreeSet<(String, String)> = BTreeSet::new();
    let mut statements: Vec<String> = Vec::new();

    for path in rust_files(&src) {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let branch = module_of(&relative);
        // `wire_types` は、宣言を生成するテストだけのモジュールである。
        if ["engine", "lib", "main", "wire_types"].contains(&branch.as_str()) {
            continue;
        }
        let source = fs::read_to_string(&path).unwrap_or_default();
        let (_, reaching) = scan_file(&source, &branch, relative.components().count());
        for statement in reaching {
            if let Some(layer) = engine_layer(&statement) {
                found.insert((branch.clone(), layer));
                statements.push(format!("{}  {statement}", relative.display()));
            }
        }
    }

    let recorded: BTreeSet<(String, String)> = ENGINE_ENTRIES_FROM_OUTSIDE
        .iter()
        .map(|(branch, layer)| (branch.to_string(), layer.to_string()))
        .collect();
    assert_eq!(
        found,
        recorded,
        "`engine/` の外から入る辺が `ENGINE_ENTRIES_FROM_OUTSIDE` と違う。\n\
         増やすなら、なぜそのレイヤを外へ見せるのかをコミットに書くこと:\n{}",
        statements.join("\n")
    );
}

fn engine_layer(statement: &str) -> Option<String> {
    let body = use_body(statement).unwrap_or(statement).trim();
    let mut rest = body.trim_start_matches("::");
    rest = rest.strip_prefix("crate::").unwrap_or(rest);
    while let Some(next) = rest.strip_prefix("super::") {
        rest = next;
    }
    leading_name(rest.strip_prefix("engine::")?)
}

const BOOK_OUTWARD_BRANCHES: [&str; 0] = [];

fn book_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/book")
}

#[test]
fn the_book_reaches_out_only_where_it_is_recorded() {
    let root = book_dir();
    let mut branches: BTreeSet<String> = BTreeSet::new();
    let mut statements: Vec<String> = Vec::new();

    for path in rust_files(&root) {
        let relative = path.strip_prefix(&root).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        let (_, reaching) = scan_file(&source, "book", relative.components().count());

        for statement in reaching {
            branches.extend(outward_branch(&statement));
            statements.push(format!("{}  {statement}", relative.display()));
        }
    }

    assert_eq!(
        branches,
        BOOK_OUTWARD_BRANCHES.map(String::from).into(),
        "`book/` から `crate` の他のモジュールへ伸びる辺が `BOOK_OUTWARD_BRANCHES` と違う。\n\
         増やすなら、なぜその向きなのかをコミットに書くこと。\n\
         共有したいものは、共有できる位置まで下げるのが先:\n{}",
        statements.join("\n")
    );
}

fn outward_branch(statement: &str) -> Option<String> {
    let body = use_body(statement).unwrap_or(statement).trim();
    let mut rest = body.trim_start_matches("::");
    rest = rest.strip_prefix("crate::").unwrap_or(rest);
    while let Some(next) = rest.strip_prefix("super::") {
        rest = next;
    }
    leading_name(rest)
}

fn engine_option_literals(code: &str) -> Vec<usize> {
    const NEEDLE: &str = "EngineOption {";
    code.match_indices(NEEDLE)
        .filter(|(at, _)| {
            let before = code[..*at].trim_end();
            if before.ends_with("struct") || before.ends_with("->") {
                return false;
            }
            let open = at + NEEDLE.len() - 1;
            match matching(&code[open..], '{', '}') {
                Some(len) => !code[open + 1..open + len - 1].trim_end().ends_with(".."),
                None => true,
            }
        })
        .map(|(at, _)| code[..at].matches('\n').count() + 1)
        .collect()
}

#[test]
fn the_engine_option_scanner_tells_a_literal_from_a_type_or_a_pattern() {
    let count = |code: &str| engine_option_literals(code).len();
    assert_eq!(
        count("pub struct EngineOption {\n    pub name: String,\n}"),
        0
    );
    assert_eq!(
        count("fn one(line: &str) -> EngineOption {\n    parse(line)\n}"),
        0
    );
    assert_eq!(
        count("if let Some(EngineOption {\n    name,\n    ..\n}) = x {}"),
        0
    );
    assert_eq!(
        count("let o = EngineOption {\n    name,\n    option_type,\n};"),
        1
    );
    assert_eq!(count("let o = EngineOption { name, ..base };"), 1);
}

#[test]
fn only_the_declaration_conversion_builds_engine_options() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let files = rust_files(&src);
    assert!(
        files.len() >= 50,
        "走査が空振りしている: {} 件",
        files.len()
    );

    let mut builders = Vec::new();
    for path in files {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        for line in engine_option_literals(&blank_out_noncode(&source)) {
            builders.push(format!("{}:{line}", relative.display()));
        }
    }

    assert!(
        builders
            .iter()
            .all(|at| at.starts_with("engine/wire.rs:")),
        "`EngineOption` を `wire.rs` の `From<OptionDefinition>` の外で組み立てている: {builders:?}"
    );
    assert_eq!(
        builders.len(),
        1,
        "`wire.rs` の組み立てが1か所でない。走査の綴りを直すこと: {builders:?}"
    );
}

const SET_OPTION: &str = "GuiCommand::SetOption(";

const SET_OPTION_VALUE: &str = "SetOption::new(";

fn set_option_builds(code: &str) -> Vec<usize> {
    code.match_indices(SET_OPTION)
        .filter(|(at, _)| {
            let open = at + SET_OPTION.len() - 1;
            let Some(len) = matching(&code[open..], '(', ')') else {
                return true;
            };
            let after = code[open + len..].trim_start();
            !(after.starts_with("=>") || after.starts_with('|'))
        })
        .map(|(at, _)| at)
        .collect()
}

#[test]
fn the_set_option_scanner_tells_a_build_from_a_match_arm() {
    assert_eq!(
        set_option_builds("GuiCommand::SetOption(name, _v) => {}").len(),
        0
    );
    assert_eq!(
        set_option_builds("GuiCommand::SetOption(..) | GuiCommand::Go(_) => 1").len(),
        0
    );
    assert_eq!(
        set_option_builds("send(&GuiCommand::SetOption(name.clone(), Some(v)))").len(),
        1
    );
}

#[test]
fn only_the_procedures_build_set_option() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let files = rust_files(&src);
    assert!(
        files.len() >= 50,
        "走査が空振りしている: {} 件",
        files.len()
    );

    let mut builders = Vec::new();
    let mut values = Vec::new();
    for path in files {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        let code = blank_out_noncode(&strip_test_modules(&source, &path));
        for _ in set_option_builds(&code) {
            builders.push(relative.display().to_string());
        }
        for _ in code.matches(SET_OPTION_VALUE) {
            values.push(relative.display().to_string());
        }
    }

    assert_eq!(
        values,
        ["engine/usi.rs"],
        "送る値を `usi.rs` の外で作っている（走査が空振りしているなら綴りを直すこと）"
    );
    assert!(
        builders.is_empty(),
        "`setoption` を手順「準備」と「値の確認」の外で組んでいる。`Usi::prepare` か \
         `Usi::check_value` を使用すること: {builders:?}"
    );
}

const SPAWNING: [&str; 3] = ["tokio::process", "process::Command", "Command::new"];

fn spawning_spellings(code: &str) -> Vec<&'static str> {
    SPAWNING
        .into_iter()
        .filter(|word| {
            code.match_indices(word).any(|(at, _)| {
                !code[..at]
                    .chars()
                    .next_back()
                    .is_some_and(|c| c.is_alphanumeric() || c == '_')
            })
        })
        .collect()
}

#[test]
fn only_the_process_module_spawns_processes() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let files = rust_files(&src);
    assert!(
        files.len() >= 50,
        "走査が空振りしている: {} 件",
        files.len()
    );

    let mut offenders = Vec::new();
    let mut seen_in_process = Vec::new();
    for path in files {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        let spelled = spawning_spellings(&blank_out_noncode(&source));
        if spelled.is_empty() {
            continue;
        }
        if relative == Path::new("engine/process.rs") {
            seen_in_process = spelled;
        } else {
            offenders.push(format!("{}  {spelled:?}", relative.display()));
        }
    }

    assert_eq!(
        seen_in_process, SPAWNING,
        "`engine/process.rs` に見えない綴りがある。走査か `SPAWNING` を直すこと"
    );
    assert!(
        offenders.is_empty(),
        "子プロセスを `engine/process.rs` の外で作っている。`process` を使用すること: {offenders:?}"
    );
}

#[test]
fn the_usi_actor_holds_no_lock() {
    let code = production_of("usi.rs");
    assert!(code.contains("struct Actor"), "アクターが `usi.rs` にない");
    let locks: Vec<usize> = lines_with(&code, &["Mutex", "RwLock"]);
    assert!(
        locks.is_empty(),
        "1つのプロセスのためにロックを使用している。状態の変更は、アクターに依頼すること: {locks:?}"
    );
}

fn production_of(relative: &str) -> String {
    let path = engine_dir().join(relative);
    let source = fs::read_to_string(&path).unwrap_or_else(|e| panic!("{relative}: {e}"));
    blank_out_noncode(&strip_test_modules(&source, &path))
}

fn lines_with(code: &str, words: &[&str]) -> Vec<usize> {
    code.lines()
        .enumerate()
        .filter(|(_, line)| words.iter().any(|word| line.contains(word)))
        .map(|(at, _)| at + 1)
        .collect()
}

fn files_where(is_match: impl Fn(&str) -> bool) -> BTreeSet<String> {
    let dir = engine_dir();
    rust_files(&dir)
        .into_iter()
        .filter_map(|path| {
            let relative = path.strip_prefix(&dir).ok()?.to_string_lossy();
            let relative = relative.replace('\\', "/");
            is_match(&production_of(&relative)).then_some(relative)
        })
        .collect()
}

#[test]
fn a_ready_engine_has_one_owner() {
    let code = production_of("engines.rs");
    let at = code
        .find("pub struct ReadyEngine")
        .expect("`ReadyEngine` がない");
    let attributes = &code[code[..at].rfind("\n\n").unwrap_or(0)..at];
    assert!(!attributes.contains("Clone"), "`ReadyEngine` を複製できる");
    assert!(!code.contains("Clone for ReadyEngine"));
    let shared = files_where(shares_a_ready_engine);
    assert!(
        shared.is_empty(),
        "`ReadyEngine` を共有している: {shared:?}"
    );
}

/// `Arc<…>` か `Rc<…>` の型引数の中に、`ReadyEngine` があるかどうかを返す。
fn shares_a_ready_engine(code: &str) -> bool {
    let shared = Regex::new(r"\b(Arc|Rc)<").expect("正規表現");
    let owned = Regex::new(r"\bReadyEngine\b").expect("正規表現");
    let is_shared = shared.find_iter(code).any(|found| {
        let mut depth = 1;
        let inside: String = code[found.end()..]
            .chars()
            .take_while(|c| {
                depth += match c {
                    '<' => 1,
                    '>' => -1,
                    _ => 0,
                };
                depth > 0
            })
            .collect();
        owned.is_match(&inside)
    });
    is_shared
}

/// 起動から `usinewgame` までの手順の、`Usi` のメソッドを呼び出しているかどうかを返す。
fn prepares_a_process(code: &str) -> bool {
    let code: String = code.split_whitespace().collect();
    [".identify(", ".prepare(", ".check_value(", ".new_game("]
        .iter()
        .any(|call| code.contains(call))
}

/// 探索を開始しているか、探索の行を受信しているかどうかを返す。
fn reads_the_lines_of_a_search(code: &str) -> bool {
    let code: String = code.split_whitespace().collect();
    ["SearchLines", "usi().search(", "usi.search("]
        .iter()
        .any(|word| code.contains(word))
}

fn runs_or_reads_the_time(code: &str) -> Vec<usize> {
    let words = [
        "async ",
        ".await",
        "Instant::now",
        "SystemTime::now",
        "elapsed()",
        "::elapsed",
    ];
    lines_with(code, &words)
}

#[test]
fn every_check_of_the_design_sees_a_usual_violation() {
    for code in [
        "engine: Arc<ReadyEngine>,",
        "engine: Arc<Mutex<Option<ReadyEngine>>>,",
    ] {
        assert!(shares_a_ready_engine(code), "{code}");
    }
    assert!(!shares_a_ready_engine(
        "state: Arc<State>,\nengine: Mutex<ReadyEngine>,"
    ));
    for code in [
        "engine.usi().new_game().await",
        "self.usi.prepare(values).await",
        "engine\n    .usi()\n    .check_value(&value, limit)",
        "usi.identify(limit)",
    ] {
        assert!(prepares_a_process(code), "{code}");
    }
    for code in [
        "engine.usi().search(position, go)",
        "engine\n    .usi()\n    .search(position, go)",
        "fn read(lines: &mut SearchLines) {}",
    ] {
        assert!(reads_the_lines_of_a_search(code), "{code}");
    }
    for code in [
        "if since.elapsed() >= LIMIT {",
        "let now = Instant::now();",
        "started.map(Instant::elapsed)",
        "async fn wait() {",
    ] {
        assert!(!runs_or_reads_the_time(code).is_empty(), "{code}");
    }
}

#[test]
fn only_engines_prepares_a_process() {
    let found = files_where(prepares_a_process);
    assert_eq!(
        found,
        BTreeSet::from(["engines.rs".to_string(), "usi.rs".to_string()]),
        "起動から `usinewgame` までの手順は、`Usi` を定義する `usi.rs` のほかは `engines.rs` だけにある"
    );
}

#[test]
fn only_search_reads_the_lines_of_a_search() {
    let found = files_where(reads_the_lines_of_a_search);
    assert_eq!(
        found,
        BTreeSet::from(["search.rs".to_string(), "usi.rs".to_string()]),
        "探索の行の受信と集約は `search.rs` だけにある"
    );
}

#[test]
fn the_rules_of_a_game_take_the_time_as_a_value() {
    for file in ["game/rules.rs", "game/clock.rs", "game/types.rs"] {
        let code = production_of(file);
        assert!(!code.trim().is_empty(), "{file} を読めない");
        let found = runs_or_reads_the_time(&code);
        assert!(
            found.is_empty(),
            "{file} が入出力を実行するか、現在の時刻を取得している: {found:?}"
        );
    }
}

const EVENT_SINKS: [&str; 2] = ["AnalysisEventSink", "GameEventSink"];

#[test]
fn the_only_traits_are_the_event_sinks() {
    let dir = engine_dir();
    let mut found = BTreeSet::new();
    for path in rust_files(&dir) {
        let relative = path.strip_prefix(&dir).unwrap_or(&path).to_string_lossy();
        let code = production_of(&relative);
        found.extend(trait_declarations(&code).into_iter().filter_map(|line| {
            let (_, name) = line.split_once("trait ")?;
            leading_name(name)
        }));
    }
    assert_eq!(
        found,
        EVENT_SINKS.map(String::from).into(),
        "下のモジュールから上のモジュールへの通知は、イベントの送信先だけにする"
    );
}

#[test]
fn a_spawn_is_seen_whatever_the_import() {
    for code in [
        "let child = std::process::Command::new(path).spawn();",
        "use tokio::{io, process::Command};",
        "use std::process::{Command, Stdio};\nlet child = Command::new(path);",
        "let child = tokio::process::Command::new(path);",
    ] {
        assert!(
            !spawning_spellings(code).is_empty(),
            "子プロセスを作る綴りを見逃している: {code}"
        );
    }

    for code in [
        "let dir = std::env::temp_dir().join(std::process::id().to_string());",
        "let line = GuiCommand::new(); EngineCommand::parse(text);",
    ] {
        assert!(
            spawning_spellings(code).is_empty(),
            "子プロセスを作らない綴りに当てている: {code}"
        );
    }
}

#[test]
fn no_layer_uses_a_crate_it_must_not() {
    let root = engine_dir();
    let mut offenders = Vec::new();

    for path in rust_files(&root) {
        let relative = path.strip_prefix(&root).unwrap_or(&path).to_path_buf();
        let Some(layer) = layer(&module_of(&relative)) else {
            continue;
        };
        if layer.forbids.is_empty() {
            continue;
        }
        let source = fs::read_to_string(&path).unwrap_or_default();
        let code = blank_out_noncode(&source);
        for name in layer.forbids {
            if !mentions_crate(&code, name) {
                continue;
            }
            offenders.push(format!(
                "{}  {name} を参照している（{} は {}）",
                relative.display(),
                layer.name,
                layer.decides
            ));
        }
    }

    assert!(
        offenders.is_empty(),
        "レイヤが使わないと決めたクレートを参照している:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_scanner_tells_an_outside_crate_from_a_sibling() {
    let (edges, outside, crates) = scan_file_all("use tauri::AppHandle;\n", "engine", 2, None);
    assert!(edges.is_empty() && outside.is_empty());
    assert!(crates.contains("tauri"), "外部クレートを見分けていない");

    let (_, _, crates) = scan_file_all("use ::tauri::AppHandle;\n", "engine", 2, None);
    assert!(
        crates.contains("tauri"),
        "`::` から始まる形を外部クレートと数えていない"
    );

    let (_, _, crates) = scan_file_all("use self::inner::X;\n", "engine", 2, None);
    assert!(crates.is_empty(), "`self::` を外部クレートと数えている");

    let (edges, _, crates) = scan_file_all("use crate::engine::registry::X;\n", "engine", 2, None);
    assert!(edges.contains("registry"), "レイヤの辺を落としている");
    assert!(crates.is_empty());
}

#[test]
fn the_engine_root_only_declares_modules() {
    let roots = std::iter::once("mod.rs".to_string())
        .chain(LAYERED_DIRS.iter().map(|dir| format!("{dir}/mod.rs")));
    let mut stray: Vec<String> = Vec::new();
    for root in roots {
        let source = fs::read_to_string(engine_dir().join(&root))
            .unwrap_or_else(|e| panic!("`engine/{root}` を読めない: {e}"));
        stray.extend(
            source
                .lines()
                .map(str::trim)
                .filter(|line| {
                    !line.is_empty()
                        && !line.starts_with("//")
                        && !line.starts_with("pub mod ")
                        && !line.starts_with("mod ")
                })
                .map(|line| format!("engine/{root}: {line}")),
        );
    }

    assert!(
        stray.is_empty(),
        "`mod.rs` に宣言以外のものがある。ここは `LAYERS` の外なので、\
         置いたものはどの検査にも掛からない。決める場所が要るならレイヤを足すこと:\n{}",
        stray.join("\n")
    );
}

#[test]
fn every_engine_file_says_what_it_hides() {
    let files = rust_files(&engine_dir());
    assert!(files.len() > LAYERS.len(), "ファイルを1つも歩いていない");

    let missing: Vec<String> = files
        .iter()
        .filter(|path| !says_what_it_hides(&fs::read_to_string(path).unwrap_or_default()))
        .map(|path| path.display().to_string())
        .collect();
    assert!(
        missing.is_empty(),
        "冒頭に `//!` の無いファイルがある。何を隠すかを1文で書くこと: {missing:?}"
    );
}

#[test]
fn every_module_is_placed_on_a_layer() {
    for Layer { name, decides, .. } in LAYERS {
        assert!(
            !decides.trim().is_empty(),
            "レイヤ `{name}` に「何を決める場所か」が書かれていない"
        );
    }

    let placed: BTreeSet<&str> = LAYERS.iter().map(|l| l.name).collect();
    let stray: Vec<String> = graph()
        .keys()
        .filter(|m| !placed.contains(m.as_str()))
        .cloned()
        .collect();

    assert!(
        stray.is_empty(),
        "どのレイヤにも載っていないモジュールがある。`LAYERS` に「何を決める場所か」を書くこと: {stray:?}"
    );
}

const WIRE_SHAPE_FILES: [&str; 3] = ["wire.rs", "game/types.rs", "launchable.rs"];

#[test]
fn wire_shapes_live_in_the_wire_shape_files() {
    let dir = engine_dir();
    let files = rust_files(&dir);
    assert!(files.len() > LAYERS.len(), "ファイルを1つも歩いていない");

    let mut stray = Vec::new();
    for path in files {
        let relative = path
            .strip_prefix(&dir)
            .expect("engine の下")
            .to_string_lossy()
            .replace('\\', "/");
        if WIRE_SHAPE_FILES.contains(&relative.as_str()) {
            continue;
        }
        let source = fs::read_to_string(&path).expect("読める");
        let code = blank_out_noncode(&strip_test_modules(&source, &path));
        for line in serde_derive_lines(&code) {
            stray.push(format!("{relative}:{line}"));
        }
    }
    assert!(
        stray.is_empty(),
        "線に出す形が `WIRE_SHAPE_FILES` の外にある。`wire.rs` へ移すこと: {stray:?}"
    );
}

const NAMES_WITHOUT_A_ROLE: [&str; 6] = ["utils", "util", "common", "misc", "helpers", "helper"];

#[test]
fn no_module_is_named_after_no_role() {
    let dir = engine_dir();
    let mut named: Vec<String> = LAYERS.iter().map(|l| l.name.to_string()).collect();
    for path in rust_files(&dir) {
        let relative = path.strip_prefix(&dir).expect("engine の下");
        let source = fs::read_to_string(&path).expect("読める");
        named.extend(inline_module_names(&blank_out_noncode(
            &strip_test_modules(&source, &path),
        )));
        named.extend(relative.components().map(|c| {
            c.as_os_str()
                .to_string_lossy()
                .trim_end_matches(".rs")
                .to_string()
        }));
    }
    assert!(named.len() > LAYERS.len(), "ファイルを1つも歩いていない");

    let found: BTreeSet<&String> = named
        .iter()
        .filter(|n| NAMES_WITHOUT_A_ROLE.contains(&n.as_str()))
        .collect();
    assert!(
        found.is_empty(),
        "役割を言わない名前のレイヤかファイルかモジュールがある。何を決める場所かで名付けること: {found:?}"
    );
}

fn says_what_it_hides(source: &str) -> bool {
    source
        .trim_start()
        .lines()
        .next()
        .and_then(|line| line.strip_prefix("//!"))
        .is_some_and(|text| !text.trim().is_empty())
}

fn without_visibility(line: &str) -> &str {
    let Some(rest) = line.strip_prefix("pub") else {
        return line;
    };
    match rest.strip_prefix('(') {
        Some(inner) => inner
            .split_once(')')
            .map_or(line, |(_, after)| after.trim_start()),
        None if rest.starts_with(' ') => rest.trim_start(),
        None => line,
    }
}

fn trait_declarations(code: &str) -> Vec<&str> {
    code.lines()
        .filter(|line| {
            let rest = without_visibility(line.trim_start());
            let rest = rest.strip_prefix("unsafe ").unwrap_or(rest);
            rest.starts_with("trait ")
        })
        .collect()
}

// rustfmt は、1行の上限の文字数を超える `#[derive(...)]` を、複数の行に分割する。
fn serde_derive_lines(code: &str) -> Vec<usize> {
    let lines: Vec<&str> = code.lines().collect();
    let mut found = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        if !lines[i].trim_start().starts_with("#[derive") {
            i += 1;
            continue;
        }
        let end = lines[i..]
            .iter()
            .position(|l| l.trim_end().ends_with(']'))
            .map_or(i, |at| i + at);
        let derive = lines[i..=end].join(" ");
        if derive.contains("Serialize") || derive.contains("Deserialize") {
            found.push(i + 1);
        }
        i = end + 1;
    }
    found
}

fn inline_module_names(code: &str) -> Vec<String> {
    code.lines()
        .filter_map(|line| {
            let rest = without_visibility(line.trim_start()).strip_prefix("mod ")?;
            let name: String = rest
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_')
                .collect();
            rest[name.len()..]
                .trim_start()
                .starts_with('{')
                .then_some(name)
        })
        .collect()
}

#[test]
fn the_shape_scanners_read_every_spelling() {
    assert!(says_what_it_hides("//! セッションを配る。\nuse x;"));
    assert!(
        !says_what_it_hides("//!\nuse x;"),
        "中身の無い `//!` を通した"
    );
    assert!(!says_what_it_hides("use x;\n//! 後ろ"));

    for spelling in [
        "trait A {}",
        "pub trait A {}",
        "pub(crate) trait A {}",
        "pub(in crate::engine) trait A {}",
        "unsafe trait A {}",
        "pub(super) unsafe trait A {}",
    ] {
        assert_eq!(trait_declarations(spelling).len(), 1, "{spelling}");
    }
    assert!(trait_declarations("impl A for B {}\nfn trait_like() {}").is_empty());

    let folded = "#[derive(\n    Debug,\n    Clone,\n    serde::Serialize,\n)]\nstruct A;\n";
    assert_eq!(
        serde_derive_lines(folded),
        [1],
        "折った derive を見落とした"
    );
    assert_eq!(
        serde_derive_lines("#[derive(Debug, Deserialize)]\nstruct A;"),
        [1]
    );
    assert!(serde_derive_lines("#[derive(Debug, Clone)]\nstruct A;").is_empty());

    assert_eq!(
        inline_module_names("mod helpers {\n}\npub(crate) mod utils {}\nmod declared;\n"),
        ["helpers", "utils"]
    );
}

fn find_cycle(graph: &BTreeMap<String, BTreeSet<String>>) -> Option<Vec<String>> {
    #[derive(Clone, Copy, PartialEq)]
    enum Mark {
        Walking,
        Done,
    }

    fn walk(
        node: &str,
        graph: &BTreeMap<String, BTreeSet<String>>,
        marks: &mut BTreeMap<String, Mark>,
        path: &mut Vec<String>,
    ) -> Option<Vec<String>> {
        marks.insert(node.to_string(), Mark::Walking);
        path.push(node.to_string());

        for next in graph.get(node).into_iter().flatten() {
            match marks.get(next.as_str()) {
                Some(Mark::Done) => continue,
                Some(Mark::Walking) => {
                    let head = path.iter().position(|n| n == next).unwrap_or(0);
                    let mut cycle = path[head..].to_vec();
                    cycle.push(next.clone());
                    return Some(cycle);
                }
                None => {
                    if let Some(cycle) = walk(next, graph, marks, path) {
                        return Some(cycle);
                    }
                }
            }
        }

        path.pop();
        marks.insert(node.to_string(), Mark::Done);
        None
    }

    let mut marks = BTreeMap::new();
    for node in graph.keys() {
        if marks.contains_key(node.as_str()) {
            continue;
        }
        if let Some(cycle) = walk(node, graph, &mut marks, &mut Vec::new()) {
            return Some(cycle);
        }
    }
    None
}

#[test]
fn no_module_depends_on_something_that_depends_back() {
    let cycle = find_cycle(&graph());

    assert!(
        cycle.is_none(),
        "モジュールが環になっている。どちらが下のレイヤかが言えない:\n{}",
        cycle.unwrap_or_default().join(" -> ")
    );
}

#[test]
fn the_declared_layers_are_not_a_cycle() {
    let declared: BTreeMap<String, BTreeSet<String>> = LAYERS
        .iter()
        .map(|l| {
            (
                l.name.to_string(),
                l.may_use.iter().map(|m| m.to_string()).collect(),
            )
        })
        .collect();

    for layer in LAYERS {
        for target in layer.may_use {
            assert!(
                declared.contains_key(*target),
                "{} の may_use にある {target} が `LAYERS` に無い",
                layer.name
            );
        }
    }

    let cycle = find_cycle(&declared);
    assert!(
        cycle.is_none(),
        "`LAYERS` が環になっている。上下が言えない2つは同位にする（どちらの may_use にも書かない）:\n{}",
        cycle.unwrap_or_default().join(" -> ")
    );
}

#[test]
fn no_permission_is_granted_without_a_real_edge() {
    let graph = graph();
    let mut unused = Vec::new();

    for layer in LAYERS {
        for target in layer.may_use {
            let used = graph
                .get(layer.name)
                .is_some_and(|edges| edges.contains(*target));
            if !used {
                unused.push(format!("{} -> {target}", layer.name));
            }
        }
    }

    assert!(
        unused.is_empty(),
        "`may_use` に実体の無い辺がある。使うようになってから足すこと:\n{}",
        unused.join("\n")
    );
}

#[test]
fn dependencies_only_point_downwards() {
    let mut upward = Vec::new();
    for (from, targets) in graph() {
        let Some(from_layer) = layer(&from) else {
            continue;
        };
        for to in targets {
            if layer(&to).is_none() {
                upward.push(format!(
                    "{from} -> {to}（{to} は `LAYERS` に無い。走査の取り違えか、`LAYERS` への載せ忘れ）"
                ));
                continue;
            }
            if !from_layer.may_use.contains(&to.as_str()) {
                upward.push(format!(
                    "{from} -> {to}（{} が使ってよいのは {:?}）",
                    from_layer.name, from_layer.may_use
                ));
            }
        }
    }

    assert!(
        upward.is_empty(),
        "許していないレイヤを使っている。共有したいものは共有できるレイヤまで下げること:\n{}",
        upward.join("\n")
    );
}

const TEST_ONLY_EDGES: [(&str, &str, &str); 4] = [
    ("game::session", "game::clock", "上限の時間の大小の比較"),
    ("game::session", "usi", "上限の時間の大小の比較"),
    (
        "option_labels",
        "options",
        "`options` のテスト用の関数で、エンジンの宣言の行を読み取る",
    ),
    ("search_turn", "process", "テスト用のエンジンのスクリプト"),
];

#[test]
fn test_only_edges_stay_in_the_tests() {
    let production = graph();
    let mut found = BTreeSet::new();
    for (from, targets) in graph_with_tests() {
        for to in targets {
            if !production[&from].contains(&to) {
                found.insert((from.clone(), to));
            }
        }
    }
    let allowed = |from: &str, to: &str| layer(from).is_some_and(|l| l.may_use.contains(&to));
    found.retain(|(from, to)| !allowed(from, to));
    let recorded = TEST_ONLY_EDGES.map(|(from, to, _)| (from.to_string(), to.to_string()));
    assert_eq!(
        found,
        recorded.into(),
        "テストだけが使用するレイヤが `TEST_ONLY_EDGES` と異なる。増やす場合は、理由を記載すること"
    );
}
