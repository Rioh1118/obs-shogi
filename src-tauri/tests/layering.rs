//! `engine/` の依存を**下向きだけ**に保つ。
//!
//! TS 側は `import/no-cycle` と `no-restricted-imports` がレイヤを強制している
//! （`CLAUDE.md` の「依存の方向」）。Rust 側に同じものが無いので、ここで見る。
//!
//! **環があると「どちらが土台か」が言えない。** 片方を読むのにもう片方が要り、
//! 片方を差し替えるともう片方が壊れる。テストの継ぎ目も作れない
//! （下の層だけを組んで回す、ができない）。
//!
//! ここで見るのは11個。
//!
//! 1. モジュール間に環が無いこと
//! 2. 決めたレイヤより上のものを、下のレイヤが `use` していないこと
//! 3. `engine/` が crate の他のモジュールを `use` していないこと
//! 4. レイヤが「使わない」と決めた外部クレートを**参照していない**こと（`Layer::forbids`）
//! 5. 子プロセスを作る綴りが `engine/child.rs` の外に無いこと（`SPAWNING`）
//! 6. `engine/` の外から入る `use` が許可リストと一致すること（`ENGINE_ENTRIES_FROM_OUTSIDE`）
//! 7. エンジンのオプションの定義を組み立てるのが `engine/option_line.rs` だけであること
//! 8. レイヤとファイルが役割を言わない名前（`utils` など）を名乗らないこと（`NAMES_WITHOUT_A_ROLE`）
//! 9. `types` のレイヤが trait を宣言しないこと
//! 10. 線に出す形（serde の derive）が決めたファイルの外に無いこと（`WIRE_SHAPE_FILES`）
//! 11. `engine/` の全部のファイルが冒頭に `//!` を持つこと
//!
//! ## 走査の限界
//!
//! **1〜3 が拾うのは `use` の行だけ。** 関数の中で完全修飾に書けば素通りするが、
//! **それは `use` を書くより目立つ**ので走査を厚くするより読み手に任せる。
//!
//! **4 は違う。** 文字列とコメントを潰した本文全体で綴りを探す——この repo は
//! `AppHandle` を1度も `use` で書かず、`app: tauri::AppHandle` と型の位置に
//! 完全修飾で置くので、`use` だけを見ると**実際に書かれる形を1つも見ない**。
//!
//! 拾う形は3つ。`use super::x`、`use crate::engine::x`、そして
//! **波括弧で並べた形**（`use crate::engine::{a::A, b::B}`）。
//! **波括弧を落とすと、書き方ひとつでレイヤを跨げる**——`use crate::engine::state::X`
//! は落ちるのに `use crate::engine::{state::X}` は通る、という形になる。
//! 走査が空振りしていないことは `the_scanner_actually_walks_the_engine` が見る。
//!
//! `use super::` は**そのファイルの親**を指す。`game/*.rs` の `use super::types`
//! は `engine::types` ではなく `engine::game::types` なので、レイヤの名前空間に
//! 混ぜない（`game` の中はレイヤを割らないので、辺として意味を持たない）。

mod scanning;

use scanning::{blank_out_noncode, matching, mentions_crate, strip_test_modules};

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

/// レイヤ。**「何を決める場所か」と「何を使ってよいか」を並べる。**
///
/// 全順序にしない。順序を付けた分だけ**許可が生まれる**——`game` と
/// `analyzer` に上下を付けると、解析のファサードが `GameManager` を持つ形が
/// 「上から下」として通ってしまう。上下が言えない2つは**同位**として持つ。
///
/// 増やすときは、そのレイヤが「何を決める場所か」を1行で言えるときだけ。
/// 言えないなら、それはレイヤではなく置き場の都合。
struct Layer {
    name: &'static str,
    /// 何を決める場所か
    decides: &'static str,
    /// `use` してよいレイヤ
    may_use: &'static [&'static str],
    /// **本文に綴りが現れてはいけない外部クレート。**
    ///
    /// `use` の行だけでなく、型の位置の完全修飾も見る（`mentions_crate`）。
    ///
    /// 許可制にしない（`tokio` / `usi` / `serde` を全部書くことになる）。
    /// ここに挙げるのは、**逆転させた境界を戻させない**ためだけ。
    forbids: &'static [&'static str],
}

/// **テストのコードだけに許す辺**（`#[cfg(test)] mod` の中の `use`）。`(使うレイヤ, 使われるレイヤ, 理由)`。
///
/// `may_use` はテストと本番を区別しないので、テストのためだけの辺を `may_use` に足すと本番の
/// コードも同じ辺を使えてしまう（コメントの「テストだけ」は実装されない）。本番の辺は
/// [`graph`]（テストの `mod` を剥いだコード）で `may_use` と、テストを含む辺はここと突き合わせる
const TEST_ONLY_EDGES: &[(&str, &str, &str)] = &[
    (
        "binding",
        "option_line",
        "申告の行を解いてテストの入力にする（`EngineOption` を組める関数は `option_line` だけ）",
    ),
    (
        "game",
        "option_line",
        "実在するエンジンの申告を解いて、対局で送る並びのテストの入力にする",
    ),
    (
        "option_labels",
        "option_line",
        "標準のエンジンの申告を解いて、全部に名前があることを見る",
    ),
];

const LAYERS: &[Layer] = &[
    Layer {
        name: "launchable",
        decides: "OS がこのファイルをエンジンとして起動させるか（起動する前に分かる範囲）",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "eval_arch",
        decides: "評価関数ファイルの先頭に書かれた型",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "types",
        decides: "線に出す形と失敗の型。何も決めない",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "candidates",
        decides: "`info` 行を候補手の一覧へ集約する（検討と対局で同じ形）と、途中経過を送る間隔",
        may_use: &["types"],
        forbids: &[],
    },
    Layer {
        name: "logging",
        decides: "ログに載せる文字列の伏字・切り詰め・間引きと、ログファイルの予算",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "child",
        decides: "子プロセスと、その標準入出力の持ち主",
        may_use: &[],
        forbids: &[],
    },
    Layer {
        name: "option_line",
        decides: "USI の `option` 行を定義に写す（定義を作るのはここだけ）",
        may_use: &["types"],
        forbids: &[],
    },
    Layer {
        name: "usi_machine",
        decides:
            "1本のプロセスとの USI の状態と、行とリクエストをどう扱うか（時計も IO も持たない）",
        may_use: &["types", "logging", "option_line"],
        forbids: &["tokio", "tokio_util"],
    },
    Layer {
        name: "protocol",
        decides: "1本のプロセスへ手順を通す（状態機械を持ち、出たことを順に行う）",
        may_use: &["types", "logging", "child", "usi_machine"],
        forbids: &[],
    },
    Layer {
        name: "registry",
        decides: "どのプロセスが生きているか",
        may_use: &["types", "logging", "child", "protocol"],
        forbids: &[],
    },
    Layer {
        name: "option_labels",
        decides: "オプションの画面の名前（日本語）と分類（表示だけ）",
        may_use: &["types"],
        forbids: &[],
    },
    Layer {
        name: "binding",
        decides: "評価関数・定跡をどの名前で送るか（その回の申告から）",
        may_use: &["types"],
        forbids: &[],
    },
    Layer {
        name: "setup",
        decides: "起動したエンジンへ設定を送り、使える状態にする手順",
        may_use: &["types", "logging", "protocol"],
        forbids: &[],
    },
    Layer {
        name: "start_failure",
        decides: "起動の失敗を、利用者が取れる行動の種類に分ける",
        may_use: &["types", "logging", "launchable", "eval_arch"],
        forbids: &[],
    },
    Layer {
        name: "start_input",
        decides: "起動に渡す利用者の選択（値・評価関数・定跡）と、起こす前と起こした直後の検査（検討・詰み探索・対局で同じ）",
        may_use: &["types", "registry", "setup", "binding"],
        forbids: &["tauri"],
    },
    Layer {
        name: "analysis::events",
        decides: "検討の出来事をどこへ流すか（宛先の trait。実装は `commands` が持つ）",
        may_use: &["types"],
        forbids: &["tauri"],
    },
    Layer {
        name: "analysis::start",
        decides: "検討と詰み探索のエンジンを起こし、その回の申告から設定を決めて送る手順と、検討の固定値",
        may_use: &["types", "protocol", "registry", "setup", "binding", "pool", "start_input"],
        forbids: &[],
    },
    Layer {
        name: "pool",
        decides: "使っていないプロセスを待機させ、どの借り手へ貸すか（起こし方は持たない）",
        may_use: &["types", "registry", "setup", "binding"],
        forbids: &["tauri"],
    },
    // `game` と `analyzer` は同位。互いを知らない
    Layer {
        name: "game",
        decides: "対局の状態機械と持ち時間",
        may_use: &[
            "types",
            "candidates",
            "logging",
            "protocol",
            "registry",
            "setup",
            "binding",
            "pool",
            "start_input",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "analysis::analyzer",
        decides: "どのプロセスが検討のものか（起動の順序と取り消し）と、その上の探索とセッション。始める・止める・貸すの判断",
        may_use: &[
            "types",
            "candidates",
            "protocol",
            "registry",
            "analysis::start",
            "pool",
            "start_input",
        ],
        forbids: &[],
    },
    // `analyzer` と同位。互いを知らない。排他は `coordinator` が持つ
    Layer {
        name: "analysis::mate_search",
        decides: "どのプロセスが詰み探索のものかと、その上の探索と結論",
        may_use: &[
            "types",
            "logging",
            "candidates",
            "protocol",
            "registry",
            "analysis::start",
            "analysis::events",
            "start_failure",
            "pool",
            "start_input",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "analysis::coordinator",
        decides: "検討と詰み探索の開始と停止を1本ずつ通し、出来事を流し、起動の失敗を分類する",
        may_use: &[
            "types",
            "logging",
            "registry",
            "analysis::analyzer",
            "analysis::mate_search",
            "start_failure",
            "analysis::events",
            "pool",
            "start_input",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "probe",
        decides: "エンジンを起こして申告だけを取る",
        may_use: &[
            "types",
            "protocol",
            "registry",
            "binding",
            "option_labels",
            "start_failure",
        ],
        forbids: &["tauri"],
    },
    Layer {
        name: "state",
        decides: "Tauri が持つ持ち物",
        may_use: &["registry", "game", "analysis::coordinator", "probe", "pool"],
        forbids: &[],
    },
    Layer {
        name: "commands",
        decides: "Tauri コマンドの入口",
        may_use: &[
            "types",
            "logging",
            "game",
            "analysis::start",
            "analysis::analyzer",
            "probe",
            "state",
            "analysis::events",
            "start_input",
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

/// `src/engine/` からの相対で、そのファイルが属するモジュール名。
///
/// `game/session.rs` は `game`。レイヤは `game` の中では割らない
/// （割ると、対局の内部を外からレイヤとして参照させることになる）。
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

/// 中も層に割るディレクトリ。`analysis/start.rs` は層 `analysis::start`。
///
/// `game/` は割らない（対局の内部を外から層として参照させない）。`analysis/` は、`tauri` を知らない
/// 宛先の trait（`events`）と、互いを知らない検討と詰み探索を、ディレクトリにまとめた後も検査で守るために割る
const LAYERED_DIRS: [&str; 1] = ["analysis"];

/// そのファイルが中を層に割るディレクトリに居れば、ディレクトリの名前
fn layered_dir_of(relative: &Path) -> Option<&'static str> {
    let first = relative.components().next()?.as_os_str().to_string_lossy();
    let is_file_inside = relative.components().count() >= 2;
    LAYERED_DIRS
        .iter()
        .copied()
        .find(|dir| is_file_inside && first == *dir)
}

/// `use` の残りから層の名前を拾う。中を層に割るディレクトリの下なら `analysis::start` の形にする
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

/// 先頭の識別子を1つ取る。`{` や `*` で始まっていれば `None`。
fn leading_name(rest: &str) -> Option<String> {
    let name: String = rest
        .chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect();
    (!name.is_empty()).then_some(name)
}

/// `use crate::engine::x` から `x` を拾う。**波括弧で並べた形も開く。**
///
/// `use super::` は `game/*.rs` では `engine::game::*` を指すので、
/// この走査では扱わない（レイヤを割っていない場所への辺は意味を持たない）。
/// ただし `engine/` 直下のファイルでは `super` = `engine` なので、
/// そちらは呼び出し側が `crate::engine::` と同じに扱う。
fn imports_from(rest: &str) -> BTreeSet<String> {
    let mut found = BTreeSet::new();

    let Some(inner) = rest.strip_prefix('{') else {
        // `use crate::engine::protocol::UsiProtocol;`
        found.extend(leading_name(rest));
        return found;
    };

    // `use crate::engine::{types::*, logging::cmd_summary};`
    // 入れ子の波括弧はこの repo に無いので、深さは数えない。
    // 出たら `every_module_is_placed_on_a_layer` が拾えない名前として現れる
    let inner = inner.trim_end_matches([';', '}']);
    for part in inner.split(',') {
        found.extend(leading_name(part.trim()));
    }
    found
}

/// `use` の行なら、`use ` から後ろを返す。
///
/// **`pub` と可視性の括弧を落としてから見る。** `pub(crate) use` は
/// `"use "` でも `"pub use "` でも始まらないので、綴りを直に比べると
/// **走査に一度も入らない**。1行足すだけでレイヤを跨げる形になる。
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

/// `use ...;` を1つずつ返す。**行で切らない。**
///
/// rustfmt は100桁を超える `use` を波括弧で折る。行単位で見ていると、
/// 折られた `use crate::engine::{` の行は中身が空に見えて**辺が1本も出ない**。
/// 依存が増えたモジュールほど検査から外れる——レイヤの違反が起きやすい側で先に穴が開く。
fn use_statements(source: &str) -> Vec<(String, usize)> {
    // **コメントも文字列も潰してから数える。** 潰さないと、`// mod tests {` や
    // `const A: &str = "mod x {";` の1行が幻の module を積み、閉じないので
    // 以降すべての `use super::` が1階層ずれる——**辺が1本も立たなくなる**。
    // `use` の中に文字列は現れないので、潰して困らない。
    let source = &blank_out_noncode(source);
    let mut found = Vec::new();
    let mut buffer = String::new();
    // **`mod` の入れ子を数える。** `super` が指す先はファイルの位置ではなく
    // その `use` を囲む**モジュール**の数で決まる。`#[cfg(test)] mod tests` の
    // 中の `use super::super::events::..` は `engine::game::events` を指すのに、
    // ファイルの深さだけで見ると `engine::events` という**存在しない辺**が立つ。
    // `fn` の中の塊は数えない（`super` の意味を変えないので）。
    let mut modules = 0usize;
    let mut nesting: Vec<bool> = Vec::new();

    for line in source.lines() {
        let line = line.trim();

        if buffer.is_empty() && use_body(line).is_none() {
            // `mod x {` は開いた塊がモジュールであることを示す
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

/// 1つの `use` が指す先。レイヤの名前と、`engine/` の外への参照。
///
/// `depth` は `engine/` からの相対パスの要素数（`protocol.rs` なら1、
/// `game/session.rs` なら2）。**`super` を数えた数が `depth` と一致したとき、
/// そこは `engine` 直下**——`game/session.rs` の `super::super::state::AppState` は
/// `crate::engine::state::AppState` と同じものを指す。
///
/// `super` が足りなければ `engine` の中のモジュール（`game::types` など）で、レイヤの辺にならない。
/// 多ければ `engine` の外へ出ている。
fn resolve(statement: &str, branch: &str, depth: usize, within: Option<&str>) -> Resolved {
    // **先頭の `::` を落とす。** `use ::tauri::AppHandle;` は Rust として正当な形で、
    // 落とさないと最初の分割片が空文字列になり、外部クレートとして数えられない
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

    // **`crate::` でも `super::` でも `self::` でもないなら外部クレート。**
    // ここで分けないと、`use tauri::AppHandle;` から辺も「外への参照」も立たない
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

    // 中を層に割るディレクトリの中から、同じディレクトリの隣を指す形（`analysis/analyzer.rs` の `use super::start`）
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
        // `engine` の中のモジュール。レイヤを割っていないので辺として意味を持たない
        std::cmp::Ordering::Less => Resolved::default(),
    }
}

/// 1つの `use` が指す先。**3つは同時に立たない。**
#[derive(Default)]
struct Resolved {
    /// `engine` 直下のレイヤ
    edges: BTreeSet<String>,
    /// `engine` の外（crate の他のモジュール）への参照
    outside: Option<String>,
    /// 外部クレートの名前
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

/// そのファイルが `use` している `engine` 直下のモジュール名と、外への参照。
fn scan_file(source: &str, branch: &str, depth: usize) -> (BTreeSet<String>, Vec<String>) {
    scan_file_within(source, branch, depth, None)
}

/// `within` は、そのファイルが中を層に割るディレクトリに居るときのディレクトリの名前（`layered_dir_of`）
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

/// モジュール名 → そのモジュールが `use` しているモジュール名。
/// 本番のコードの辺（`#[cfg(test)] mod` を剥いで数える）
fn graph() -> BTreeMap<String, BTreeSet<String>> {
    edges_of(true)
}

/// テストを含む全部の辺
fn graph_with_tests() -> BTreeMap<String, BTreeSet<String>> {
    edges_of(false)
}

fn edges_of(production_only: bool) -> BTreeMap<String, BTreeSet<String>> {
    let root = engine_dir();
    let mut graph: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();

    for path in rust_files(&root) {
        let relative = path.strip_prefix(&root).unwrap_or(&path);
        let module = module_of(relative);
        // `engine/mod.rs` はレイヤに載せない（`pub mod` を並べるだけの場所）。
        // 何も置かないことは `the_engine_root_only_declares_modules` が見る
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

    // **辺が1本も取れていなくてもモジュール名は並ぶ。** 走査が空振りすると
    // 「違反0」で緑になるので、既知の辺を名指しで固定する。
    // `protocol.rs` は波括弧で `use` しているので、そこが取れていれば
    // 波括弧を開けている
    for (from, to) in [
        ("registry", "protocol"),
        ("protocol", "types"),
        ("state", "game"),
    ] {
        assert!(
            graph.get(from).is_some_and(|e| e.contains(to)),
            "既知の辺 `{from} -> {to}` が取れていない。走査が空振りしている"
        );
    }
}

/// 中を層に割るディレクトリ（`analysis/`）の中。`use super::x` は隣の層、`super` を2つ数えれば `engine` 直下。
/// 外からは `crate::engine::analysis::x` が層 `analysis::x` を指す
#[test]
fn the_scanner_splits_a_layered_dir_into_layers() {
    let (edges, _) = scan_file_within(
        "use super::start::StartInput;\n",
        "engine",
        2,
        Some("analysis"),
    );
    assert_eq!(edges, BTreeSet::from(["analysis::start".to_string()]));

    let (edges, _) = scan_file_within(
        "use super::super::types::Side;\n",
        "engine",
        2,
        Some("analysis"),
    );
    assert_eq!(edges, BTreeSet::from(["types".to_string()]));

    let (edges, _) = scan_file(
        "use crate::engine::analysis::{events::AnalysisEvent, start::StartInput};\n",
        "engine",
        1,
    );
    assert_eq!(
        edges,
        BTreeSet::from([
            "analysis::events".to_string(),
            "analysis::start".to_string()
        ])
    );
    assert_eq!(
        module_of(Path::new("analysis/start.rs")),
        "analysis::start",
        "ディレクトリの中のファイルが層の名前にならない"
    );
    assert_eq!(module_of(Path::new("game/session.rs")), "game");
}

/// 走査そのものを、文字列を直に食わせてテストする。
///
/// **現物を食わせて「既知の辺が取れている」では、取れていない綴りが増えても気付けない。**
/// 拾うべき形と拾ってはいけない形を1つずつ並べて、境目を固定する。
#[test]
fn the_scanner_reads_every_spelling_of_use() {
    // 1行に収まる形
    let (edges, out) = scan_file("use crate::engine::state::AppState;\n", "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "素の形が取れていない"
    );
    assert!(out.is_empty());

    // **折り返された波括弧。** rustfmt が100桁を超えると自動でこう折る
    let source = "use crate::engine::{\n    protocol::UsiProtocol,\n    state::AppState,\n};\n";
    let (edges, _) = scan_file(source, "engine", 1);
    assert_eq!(
        edges,
        ["protocol", "state"].map(String::from).into(),
        "折り返した `use` から辺が取れていない"
    );

    // 1行に収まる波括弧
    let (edges, _) = scan_file(
        "use crate::engine::{types::*, logging::cmd_summary};\n",
        "engine",
        1,
    );
    assert_eq!(edges, ["logging", "types"].map(String::from).into());

    // **可視性が付いた形。** `pub use` を特別扱いする以上、その兄弟も要る。
    // `pub(crate) use` は `"use "` でも `"pub use "` でも始まらないので、
    // 綴りを直に比べる形だと**走査に一度も入らない**——1行足すだけでレイヤを跨げる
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

    // **`super` を数えた数が深さと一致すれば `engine` 直下。**
    // `game/session.rs`（深さ2）の `super::super::state` は `crate::engine::state` と同じ
    let (edges, _) = scan_file("use super::super::state::AppState;\n", "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "`super::super::` がレイヤの辺として取れていない"
    );

    // 足りなければ `engine` の中のモジュール。レイヤを割っていないので辺にならない
    let (edges, out) = scan_file("use super::types::Side;\n", "engine", 2);
    assert!(
        edges.is_empty(),
        "`game` の中への辺をレイヤの辺として数えている"
    );
    assert!(out.is_empty());

    // `engine/` 直下（深さ1）の `super` は `engine` そのもの
    let (edges, _) = scan_file("use super::protocol::UsiProtocol;\n", "engine", 1);
    assert_eq!(edges, ["protocol"].map(String::from).into());

    // **多すぎれば `engine` の外。** `crate::CLOSE_TIMEOUT` と同じものを指す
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

    // **`mod` の入れ子は `super` の意味を変える。**
    // `game/session.rs`（深さ2）の `mod tests` の中では、`engine::game` へ戻るのに
    // `super::super` が要る——そこはレイヤの辺ではない
    let source = "#[cfg(test)]\nmod tests {\n    use super::super::events::RecordedEvents;\n}\n";
    let (edges, out) = scan_file(source, "engine", 2);
    assert!(
        edges.is_empty(),
        "`mod tests` の中の `super::super::` をレイヤの辺として数えている: {edges:?}"
    );
    assert!(out.is_empty(), "外への参照として数えている: {out:?}");

    // その中から本当に `engine::state` を指す形は、レイヤの辺として取れること
    let source = "#[cfg(test)]\nmod tests {\n    use super::super::super::state::AppState;\n}\n";
    let (edges, _) = scan_file(source, "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "`mod` の中からレイヤを跨ぐ形が取れていない"
    );

    // **コメントの中の `mod {` を module として数えない。**
    // 数えると幻の module が積まれ、閉じないので以降の `use` が全部ずれる
    let source = "// 置き場の例: `mod tests {` のような形\nuse super::registry::EngineId;\n";
    let (edges, _) = scan_file(source, "engine", 1);
    assert_eq!(
        edges,
        ["registry"].map(String::from).into(),
        "コメントの中の `mod {{` を module として数えている"
    );

    // 文字列の中の括弧も同じ
    let source = "const A: &str = \"mod x {\";\nuse super::registry::EngineId;\n";
    let (edges, _) = scan_file(source, "engine", 1);
    assert_eq!(edges, ["registry"].map(String::from).into());

    // `fn` の中の塊は `super` の意味を変えない
    let source = "fn f() {\n    use super::super::state::AppState;\n}\n";
    let (edges, _) = scan_file(source, "engine", 2);
    assert_eq!(
        edges,
        ["state"].map(String::from).into(),
        "`fn` の塊を `mod` として数えている"
    );
}

/// `engine/` が crate の他のモジュールを知らないこと。
///
/// **レイヤの一番上より、さらに上。** ここを見ないと、`engine` の中から
/// `crate::CLOSE_TIMEOUT` のように上を引く行が素通りする
/// （`use crate::engine::` で始まらないので、レイヤの走査には現れない）。
///
/// `super` を数えすぎた形（`analyzer.rs` の `use super::super::X`）も同じところを指す。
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

/// `engine/` の外から `engine/` のレイヤへ入る `use` の許可リスト。**（入る側のモジュール, レイヤ）で持つ。**
///
/// 出る辺は上のテストが止める。**入る辺はこの許可リストが止める。** 許可リストが無いと、
/// `ai_library` に `use crate::engine::state::AppState;` を1行書くだけで、
/// 「`commands` より下は `AppState` を受け取らない」という規則を外から迂回できる。
/// 同じ crate の中なので Cargo も止めない。
///
/// crate の根（`lib.rs`）は数えない。コマンドを登録し `AppState` を組む場所で、
/// `engine` のレイヤを外へ見せるのがそこの仕事。
///
/// いま在るのは、候補の一覧が「起動できるか」の答え（`engine/launchable.rs` の冒頭）と
/// 評価関数の型（`engine/eval_arch.rs` の冒頭）を、起動の側と共有するため。
/// `search` が `logging` を読むのは、送れなかったことを記録する間隔 `EMIT_WARN_INTERVAL` を
/// 検討・対局と1つにするため（その定数の doc）。`logging` は他のレイヤを使わない位置にある。
const ENGINE_ENTRIES_FROM_OUTSIDE: [(&str, &str); 3] = [
    ("ai_library", "eval_arch"),
    ("ai_library", "launchable"),
    ("search", "logging"),
];

/// `engine/` の外から入っている（モジュール, レイヤ）が、許可リストと一致すること。
///
/// **等値で見る。** 下限だと、使うのをやめて辺が消えたときに許可リストだけが残る。
/// 許可リストが空でないので、走査が何も拾わなくなった場合もここで赤くなる。
#[test]
fn the_engine_is_entered_from_outside_only_where_it_is_recorded() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut found: BTreeSet<(String, String)> = BTreeSet::new();
    let mut statements: Vec<String> = Vec::new();

    for path in rust_files(&src) {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let branch = module_of(&relative);
        if branch == "engine" || branch == "lib" || branch == "main" {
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

/// 外へ出ている `use` が `engine` を指していれば、そのレイヤの名前。
///
/// `crate::engine::launchable::…` も `super::super::engine::launchable::…` も `launchable`。
fn engine_layer(statement: &str) -> Option<String> {
    let body = use_body(statement).unwrap_or(statement).trim();
    let mut rest = body.trim_start_matches("::");
    rest = rest.strip_prefix("crate::").unwrap_or(rest);
    while let Some(next) = rest.strip_prefix("super::") {
        rest = next;
    }
    leading_name(rest.strip_prefix("engine::")?)
}

/// `book/` が `crate` の他のモジュールへ伸ばす辺の許可リスト。**モジュールの名前で持つ。**
///
/// **1件で始められるのはいまだけ。** 2本目が生えた時点で「どちらが依存される側か」が
/// 消えるが、`book/mod.rs` は「これを見ている機械は無い」と自分で書いていて
/// （TODO(#399)）、実際に何も落ちない。1本しか無いうちに許可リストを張る。
///
/// **足すときは向きの理由をコミットに書くこと。** いま在る1本は、綴りを局面に
/// する実装を `book` へ写すと SFEN の受理集合が3つ目になる（いま既に2つある。
/// TODO(#236)）ため借りている（`book/walk.rs` の `start_position`）。
const BOOK_OUTWARD_BRANCHES: [&str; 1] = ["search"];

fn book_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/book")
}

/// `book/` が知っている `crate` の他のモジュールが、許可リストと一致すること。
///
/// **`engine` と同じ走査を通す。** 自前で `crate::` を探す形にすると、
/// `use super::super::super::x` で出る辺を黙って通す —— `resolve` は
/// `super` の数と深さを突き合わせて外向きを判定するので、そちらに任せる。
///
/// **等値で見る。** 下限だと、借りるのをやめて辺が消えたときに許可リストだけが残り、
/// 「まだ借りている」と読ませる。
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

/// 外へ出ている `use` から、行き先のモジュールの名前を取る。
///
/// `crate::search::…` も `super::super::super::search::…` も `search`。
/// **モジュールより細かく持たない** —— 同じモジュールの別のレイヤへ移っただけで赤くすると、
/// 許可リストが「どこを借りているか」ではなく「どの綴りか」の写しになる。
fn outward_branch(statement: &str) -> Option<String> {
    let body = use_body(statement).unwrap_or(statement).trim();
    let mut rest = body.trim_start_matches("::");
    rest = rest.strip_prefix("crate::").unwrap_or(rest);
    while let Some(next) = rest.strip_prefix("super::") {
        rest = next;
    }
    leading_name(rest)
}

/// `code` の中で `EngineOption { .. }` を**組み立てている**行（1始まり）。
///
/// 宣言（`struct EngineOption {`）、戻り値の型（`-> EngineOption {`）、分解のパターン
/// （本体が `..` で終わる `EngineOption { name, .. }`）は組み立てではないので数えない。
/// 数えると、読むだけのコードが型の別名などで走査を避けることになる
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
    // 構造体の更新（`..base`）は組み立て
    assert_eq!(count("let o = EngineOption { name, ..base };"), 1);
}

/// エンジンのオプションの定義（`EngineOption`）を組み立てるのは `engine/option_line.rs` だけ。
///
/// 組み立てる経路が2つあると、同じ `option` 行が経路によって違う定義になる
/// （`usi` crate の解析は `combo` の選択肢に `var` の語を混ぜ、既定値を1語目で切る）。
#[test]
fn only_the_option_line_parser_builds_engine_options() {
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
            .all(|at| at.starts_with("engine/option_line.rs:")),
        "`EngineOption` を `option_line.rs` の外で組み立てている: {builders:?}"
    );
    assert!(
        !builders.is_empty(),
        "`option_line.rs` の組み立ても見つからない。走査の綴りを直すこと"
    );
}

/// `setoption` を組む綴り。**組むのは状態機械（`engine/usi_machine.rs`）の「準備」と「値の確認」の2か所だけ**
/// （本番のコード。`UsiMachine::prepare` と `check_value`。手順 `UsiProtocol::prepare` と `check_value` が頼む）。
///
/// 送る手順（並べた順、`isready` を必ず送り `readyok` を待つ）を別の場所に書くと、片方にだけ
/// 直しが入る。食い違いはエンジンを起こしてからしか出ない（`setup.rs` の `//!`）。
const SET_OPTION: &str = "GuiCommand::SetOption(";

/// `code` の中で `SetOption` を**組んでいる**位置。`match` のマッチアーム（閉じ括弧の後が `=>` か `|`）は
/// 読んでいるだけなので数えない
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
    for path in files {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        let code = blank_out_noncode(&strip_test_modules(&source, &path));
        for _ in set_option_builds(&code) {
            builders.push(relative.display().to_string());
        }
    }

    assert!(
        builders.iter().any(|at| at == "engine/usi_machine.rs"),
        "`usi_machine.rs` の組み立ても見つからない。走査の綴りを直すこと"
    );
    assert_eq!(
        builders,
        ["engine/usi_machine.rs", "engine/usi_machine.rs"],
        "`setoption` を手順「準備」と「値の確認」の外で組んでいる。`setup::checked_prepare` か \
         `setup::check_book_path_support` を通すこと"
    );
}

/// 子プロセスを作る綴り。**`engine/child.rs` の外に1つも現れないこと。**
///
/// `tokio::process` だけを見ると、`std::process::Command::new(..).spawn()` も
/// `use tokio::{process::Command}` も素通りする。`use std::process::{Command, ..}` の形は
/// `process::Command` と綴らないが、作る側で `Command::new` が要る。
const SPAWNING: [&str; 3] = ["tokio::process", "process::Command", "Command::new"];

/// `code` に現れる `SPAWNING` の綴り。**語の頭から当てる**（`GuiCommand::new` を
/// `Command::new` と読まない）。コメントと文字列は呼び出し側が潰してから渡す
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

/// 子プロセスを作れるのは `engine/child.rs` だけ。
///
/// `child` は stdin・stdout・プロセスを別々の持ち主にし、書き手と読み手を1回きりにし、
/// 捨てればプロセスグループごと落とす。外で子プロセスを作ると、その約束を通らない
/// 2本目の書き手や、落とす経路の無い子プロセスが作れる。**`forbids` はクレート単位なので
/// `tokio` や `std` の一部だけは止められない。** 綴りで止める（`SPAWNING`）。
///
/// テストも見る。子プロセスを起こすテストの台本は `child::script` が持つ。
#[test]
fn only_the_child_layer_spawns_processes() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let files = rust_files(&src);
    assert!(
        files.len() >= 50,
        "走査が空振りしている: {} 件",
        files.len()
    );

    let mut offenders = Vec::new();
    let mut seen_in_child = Vec::new();
    for path in files {
        let relative = path.strip_prefix(&src).unwrap_or(&path).to_path_buf();
        let source = fs::read_to_string(&path).unwrap_or_default();
        let spelled = spawning_spellings(&blank_out_noncode(&source));
        if spelled.is_empty() {
            continue;
        }
        if relative == Path::new("engine/child.rs") {
            seen_in_child = spelled;
        } else {
            offenders.push(format!("{}  {spelled:?}", relative.display()));
        }
    }

    assert_eq!(
        seen_in_child, SPAWNING,
        "`engine/child.rs` に見えない綴りがある。走査か `SPAWNING` を直すこと"
    );
    assert!(
        offenders.is_empty(),
        "子プロセスを `engine/child.rs` の外で作っている。`child` を通すこと: {offenders:?}"
    );
}

/// 1本のプロセスとのやりとり（`engine/protocol.rs` と `engine/protocol/`）は、ロックを持たない。
/// 状態機械を持つのはアクター1本（`run_actor`）で、ハンドルは列で頼む。
/// ロックを足すと、アクターを通らずに状態へ触る経路ができ、書く行の順（不変条件1）をアクターだけで決められなくなる。
///
/// 本番のコードだけを見る（テストの台本が `Mutex` を使うのは構わない）。コメントと文字列は潰してから見る
#[test]
fn the_usi_actor_holds_no_lock() {
    let dir = engine_dir();
    let files: Vec<PathBuf> = rust_files(&dir)
        .into_iter()
        .filter(|path| {
            let relative = path.strip_prefix(&dir).unwrap_or(path);
            relative == Path::new("protocol.rs") || relative.starts_with("protocol")
        })
        .collect();
    assert!(
        files.len() >= 2,
        "`protocol.rs` と `protocol/` が見つからない。走査の場所を直すこと: {files:?}"
    );

    let mut locks = Vec::new();
    for path in files {
        let source = fs::read_to_string(&path).unwrap_or_default();
        let code = blank_out_noncode(&strip_test_modules(&source, &path));
        for (at, line) in code.lines().enumerate() {
            if line.contains("Mutex") || line.contains("RwLock") {
                locks.push(format!("{}:{}", path.display(), at + 1));
            }
        }
    }
    assert!(
        locks.is_empty(),
        "1本のプロセスのためにロックを持っている。状態はアクター（`run_actor`）に頼んで変えること: {locks:?}"
    );
}

/// 綴りの判定そのものを、文字列を直に食わせてテストする。
///
/// **現物を食わせて違反0、では判定が壊れても緑になる。**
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

/// レイヤが「使わない」と決めた外部クレートを**参照していない**こと。
///
/// **具象への依存を trait で逆転する規則の核はここにある。** `game/` から `tauri` への `use` が
/// 1本も無いから、対局の状態機械はプロセスもランタイムも無しで回せる
/// （`test_runner` / `runner_with_events` / `manager.rs` の3本がその形）。
///
/// 規則を書いただけだと、`Runner` に `AppHandle` を1本引いても
/// `verify:rust` は全部緑のまま通る。壊れるのは上の継ぎ目で、それを直す
/// 一番素直な形が `app: Option<AppHandle>`——**改修前の
/// 状態そのもの**。だから規則と一緒に機械を置く。
///
/// **許可制にしない。** `tokio` / `usi` / `serde` を全部書くことになり、
/// レイヤを足すたびに写経が増える。挙げるのは逆転させた境界だけ。
///
/// **`use` の行だけでは足りない。** この repo は `AppHandle` を1度も `use` で
/// 書いていない——`analysis/coordinator.rs` も `commands/game.rs` も `app: tauri::AppHandle` と
/// 型の位置に完全修飾で置く。`use` しか見ない検査は、**実際に書かれる綴りを
/// 1つも見ていない**ことになる。だから本文も見る。
///
/// 見るのは文字列とコメントを潰した写しなので、`session.rs` や `events.rs` の
/// doc が `tauri::AppHandle` に言及していても当たらない。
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

/// 走査が外部クレートを見分けていること。
///
/// **`use tauri::AppHandle;` は `crate::` でも `super::` でも始まらない。**
/// そこを分けないと、辺も「外への参照」も立たないまま通る。
#[test]
fn the_scanner_tells_an_outside_crate_from_a_sibling() {
    let (edges, outside, crates) = scan_file_all("use tauri::AppHandle;\n", "engine", 2, None);
    assert!(edges.is_empty() && outside.is_empty());
    assert!(crates.contains("tauri"), "外部クレートを見分けていない");

    // **先頭に `::` が付いた形。** ローカルの同名モジュールと区別したいときに書く
    let (_, _, crates) = scan_file_all("use ::tauri::AppHandle;\n", "engine", 2, None);
    assert!(
        crates.contains("tauri"),
        "`::` から始まる形を外部クレートと数えていない"
    );

    // `self::` は自分の中。外ではない
    let (_, _, crates) = scan_file_all("use self::inner::X;\n", "engine", 2, None);
    assert!(crates.is_empty(), "`self::` を外部クレートと数えている");

    // レイヤの辺は今までどおり立つ
    let (edges, _, crates) = scan_file_all("use crate::engine::registry::X;\n", "engine", 2, None);
    assert!(edges.contains("registry"), "レイヤの辺を落としている");
    assert!(crates.is_empty());
}

/// `engine/mod.rs` が `pub mod` を並べるだけであること。
///
/// **ここはレイヤの表の外にある**（`graph()` が飛ばす）ので、置いたものは
/// どの検査にも掛からない。`pub const` を置けば、上下の言えない2つが
/// そこを共有の置き場にできる。`pub fn` を置いて `use super::f;` で呼べば、
/// レイヤ3からレイヤ8へ届く経路が4つの検査すべて緑のまま通る。
///
/// 何か置きたくなったら、それは**レイヤを1つ足す合図**（`LAYERS` に
/// 「何を決める場所か」を1行で書けるなら足してよい）。
#[test]
fn the_engine_root_only_declares_modules() {
    // 中を層に割るディレクトリの `mod.rs` も層の外（`edges_of` が飛ばす）なので、同じく宣言だけにする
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

/// `engine/` の全部のファイルが冒頭に `//!` を持つこと。
///
/// レイヤの `decides` はレイヤの単位で、ファイルが何を隠すかまでは言わない。冒頭が無いファイルは、
/// 中身の型の doc がファイルを作った時点の役割を語るだけになり、実態とずれても誰も気づかない。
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

/// レイヤに載っていないモジュールを残さない。
///
/// **載せ忘れは素通りする**ので、ここで拾う。新しいモジュールを足した人は、
/// それが何を決める場所かを `LAYERS` に1行で書くことになる。
#[test]
fn every_module_is_placed_on_a_layer() {
    // 「何を決める場所か」を空にしない。空で置けるなら、それはレイヤではなく置き場の都合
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

/// `types` のレイヤが trait を宣言しないこと。
///
/// `types` は「何も決めない」レイヤで、全レイヤが `use` してよい。そこに trait を置くと、その契約
/// （いつ呼ばれ、何を待ってはいけないか）まで全レイヤから見え、どのレイヤの判断なのかが言えなくなる。
/// trait は、それを呼ぶレイヤのすぐ下に置く（`analysis::events`、`game::events`）。
#[test]
fn the_types_layer_declares_no_trait() {
    let path = engine_dir().join("types.rs");
    let source = fs::read_to_string(&path).expect("types.rs を読める");
    let code = blank_out_noncode(&strip_test_modules(&source, &path));
    let found = trait_declarations(&code);
    assert!(
        !code.trim().is_empty() && found.is_empty(),
        "`types.rs` が trait を宣言している。呼ぶレイヤのすぐ下へレイヤを足して置くこと: {found:?}"
    );
}

/// 線に出す形（serde の derive）を置いてよいファイル。`engine/` からの相対。
///
/// 線の欄は TS の `rust-types.ts` が同じ綴りで写す。置き場が散ると、写しを直すときに
/// Rust の側の正本を探し回ることになり、片側だけ変わった欄をフロントが空として読む。
///
/// - `types.rs`: 検討と起動の線の形
/// - `game/types.rs`: 対局の線の形（`game` のレイヤの内側に閉じる）
/// - `launchable.rs`: 起動できるかの答え。`ai_library` が線へ載せる（`ENGINE_ENTRIES_FROM_OUTSIDE`）
const WIRE_SHAPE_FILES: [&str; 3] = ["types.rs", "game/types.rs", "launchable.rs"];

/// serde の derive が `WIRE_SHAPE_FILES` の外に無いこと。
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
        "線に出す形が `WIRE_SHAPE_FILES` の外にある。`types.rs` へ移すこと: {stray:?}"
    );
}

/// 役割を言わない名前（`docs/rules/common.md` の R-DUP-5）。
///
/// こう名乗るレイヤは `decides` が「と」で繋がり、呼び出し側の違う2つの判断が同居する。
/// 片方の呼び出し側が増えるたびにレイヤの `may_use` が太り、もう片方の判断まで下のレイヤから見えるようになる。
const NAMES_WITHOUT_A_ROLE: [&str; 6] = ["utils", "util", "common", "misc", "helpers", "helper"];

/// `engine/` のレイヤ、ファイル、ファイルの中の `mod x { … }` が、役割を言わない名前を名乗らないこと。
///
/// レイヤの中のファイル（`game/` の中）も見る。レイヤを割らない場所でも、名前が役割を言わないと
/// 次に足す判断の置き場として選ばれる。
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

/// 冒頭の `//!` が中身のある1文で始まるか
fn says_what_it_hides(source: &str) -> bool {
    source
        .trim_start()
        .lines()
        .next()
        .and_then(|line| line.strip_prefix("//!"))
        .is_some_and(|text| !text.trim().is_empty())
}

/// 可視性（`pub`、`pub(crate)`、`pub(in …)`）を外した残り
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

/// trait の宣言の行。可視性と `unsafe` を外してから見る
fn trait_declarations(code: &str) -> Vec<&str> {
    code.lines()
        .filter(|line| {
            let rest = without_visibility(line.trim_start());
            let rest = rest.strip_prefix("unsafe ").unwrap_or(rest);
            rest.starts_with("trait ")
        })
        .collect()
}

/// serde の derive が始まる行（1始まり）。**rustfmt は100桁を超えた derive を1トレイト1行に折る**ので、
/// `]` で終わる行までつないでから見る（`tests/serde_naming.rs` と同じ読み方）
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

/// ファイルの中で `mod x { … }` と開いたモジュールの名前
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

/// 上の4つの読み方が、書き方を変えても同じものを拾うこと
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

/// 環を1つ探す。見つかれば辿った順に返す。
///
/// **長さ2で打ち切らない。** `a → b → c → a` は「互いに `use` し合う2つ」を
/// 探すだけの検査には映らないのに、上下が言えないことは同じ。
/// レイヤは同位を許すので、順序では環を消せない。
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
                // いま辿っている道の上に戻った = 環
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

/// 環が無いこと。
///
/// 環は「上下が言えない」そのものなので、レイヤの違反より重い。
/// 先に見つけて、どこが噛み合っているかを名指しで出す。
#[test]
fn no_module_depends_on_something_that_depends_back() {
    let cycle = find_cycle(&graph());

    assert!(
        cycle.is_none(),
        "モジュールが環になっている。どちらが土台かが言えない:\n{}",
        cycle.unwrap_or_default().join(" -> ")
    );
}

/// **宣言そのものが環でないこと。**
///
/// `may_use` は手で書く。全順序をやめて同位を許した結果、
/// `a` が `b` を、`b` が `c` を、`c` が `a` を使ってよい、と**書けてしまう**。
/// そう書くと `dependencies_only_point_downwards` は全部通り、
/// 実際に環を作っても `no_module_depends_on_something_that_depends_back` が
/// 落ちるまで気付けない。**表のほうが先に壊れる**ので、表を先に見る。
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

/// **使っていない許可を残さない。**
///
/// `may_use` は手で書く。実体の無い辺を残すと、表は「いま何がどう分かれているか」の
/// 記述ではなく願望になり、そのぶんだけ**先回りで許可が置かれる**。
/// `commands → protocol` が残っていれば、`send_usi(state, engine_id, line)` を
/// `commands/game.rs` に足して `registry.get()` → `send_command()` と書く形が
/// 全部の検査を緑で通る——`commands/mod.rs` の「判断を書かない」に反しているのに。
///
/// 辺を1本増やすたびに表を触ることになる。
/// つまり、モジュールを足すときにレイヤを決めることになる。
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

/// 許していないレイヤを `use` していないこと。
#[test]
fn dependencies_only_point_downwards() {
    let mut upward = Vec::new();
    for (from, targets) in graph() {
        let Some(from_layer) = layer(&from) else {
            continue;
        };
        for to in targets {
            // **レイヤに無い行き先を黙って飛ばさない。** 飛ばすと、走査が名前を
            // 取り違えて存在しないモジュールへ辺を立てても誰も気付かない。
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

/// テストのコードの辺は、`may_use` か [`TEST_ONLY_EDGES`] に在ること。テストだけに許した辺は、
/// 本番のコードに現れないこと、そしてテストに実際に在ること
#[test]
fn test_only_edges_stay_in_the_tests() {
    let production = graph();
    let with_tests = graph_with_tests();
    let mut offenders = Vec::new();
    for (from, targets) in &with_tests {
        let Some(layer) = layer(from) else { continue };
        for to in targets {
            if layer.may_use.contains(&to.as_str()) {
                continue;
            }
            if !TEST_ONLY_EDGES.iter().any(|(f, t, _)| f == from && t == to) {
                offenders.push(format!("{from} -> {to}"));
            }
        }
    }
    assert!(
        offenders.is_empty(),
        "テストが許していないレイヤを使っている。テストのためだけなら TEST_ONLY_EDGES に理由と足すこと: {offenders:?}"
    );

    for (from, to, _) in TEST_ONLY_EDGES {
        let in_production = production.get(*from).is_some_and(|t| t.contains(*to));
        assert!(
            !in_production,
            "テストだけに許した {from} -> {to} を本番のコードが使っている。本番で要るなら may_use へ"
        );
        let in_tests = with_tests.get(*from).is_some_and(|t| t.contains(*to));
        assert!(
            in_tests,
            "{from} -> {to} はもうテストに無い。TEST_ONLY_EDGES から消すこと"
        );
    }
}
