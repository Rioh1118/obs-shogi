use std::fs;
use std::path::{Path, PathBuf};

mod scanning;
use scanning::{blank_out_comments, blank_out_noncode};

const THE_ONE_ANNOUNCER: &str = "src/search/announce.rs";

const NOT_CALLERS: [&str; 2] = ["src/search/announce.rs", "src/search/types.rs"];

const EVENT_NAME: &str = "position-index-state";

const EXPECTED_EMIT_SITES: usize = 2;

fn callers() -> Vec<PathBuf> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut out = Vec::new();
    walk(&root, &mut out);
    let skip: Vec<PathBuf> = NOT_CALLERS
        .iter()
        .map(|r| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(r))
        .collect();
    out.retain(|p| !skip.contains(p));
    assert!(
        out.len() > 50,
        "`src` を歩けていない（{}件）。走査が空振りしたのを緑と読まないこと",
        out.len()
    );
    out
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let entries = fs::read_dir(dir).unwrap_or_else(|e| panic!("{} を歩けない: {e}", dir.display()));
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            walk(&p, out);
        } else if p.extension().is_some_and(|x| x == "rs") {
            out.push(p);
        }
    }
}

fn rel(p: &Path) -> String {
    p.strip_prefix(env!("CARGO_MANIFEST_DIR"))
        .unwrap_or(p)
        .to_string_lossy()
        .into_owned()
}

fn read_code(rel: &str) -> String {
    blank_out_noncode(&read_raw(rel))
}

fn read_with_strings(p: &Path) -> String {
    let s = fs::read_to_string(p).unwrap_or_else(|e| panic!("{} を読めない: {e}", p.display()));
    blank_out_comments(&s)
}

fn read_raw(rel: &str) -> String {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(rel);
    fs::read_to_string(&p).unwrap_or_else(|e| panic!("{} を読めない: {e}", p.display()))
}

#[test]
fn no_caller_emits_the_index_state_itself() {
    let offenders: Vec<String> = callers()
        .into_iter()
        .filter(|p| {
            let with_strings = read_with_strings(p);
            with_strings.contains("EVT_INDEX_STATE") || with_strings.contains(EVENT_NAME)
        })
        .map(|p| rel(&p))
        .collect();

    assert!(
        offenders.is_empty(),
        "状態を出す箇所が `{THE_ONE_ANNOUNCER}` の外にある: {offenders:?}\n\
         `announce_state`（終端）か `announce_progress`（進行中）を通すこと。\
         生で組むと、旗を知らない側が伏せたまま出す",
    );
}

#[test]
fn the_announcer_still_emits_from_both_paths() {
    let code = read_code(THE_ONE_ANNOUNCER);
    let sites = code.matches("emit(app, EVT_INDEX_STATE,").count();
    assert_eq!(
        sites, EXPECTED_EMIT_SITES,
        "{THE_ONE_ANNOUNCER} の emit が {sites} 箇所（終端と進行中で {EXPECTED_EMIT_SITES} 箇所のはず）。\n\
         増やしたならこの数も動かすこと——減っているなら、その経路の状態は誰も出せない",
    );
}

#[test]
fn no_caller_builds_the_payload_itself() {
    let offenders: Vec<String> = callers()
        .into_iter()
        .filter(|p| {
            let code = blank_out_noncode(&read_with_strings(p));
            code.contains("IndexStatePayload::of") || code.contains("IndexStatePayload {")
        })
        .map(|p| rel(&p))
        .collect();

    assert!(
        offenders.is_empty(),
        "旗を組む箇所が `{THE_ONE_ANNOUNCER}` の外にある: {offenders:?}\n\
         状態と旗の対応は `IndexAnnouncement` / `IndexProgress` の写像1箇所で決めること",
    );
}

#[test]
fn no_caller_builds_a_place_warning_itself() {
    let offenders: Vec<String> = callers()
        .into_iter()
        .filter(|p| blank_out_noncode(&read_with_strings(p)).contains("IndexWarnPayload::place"))
        .map(|p| rel(&p))
        .collect();

    assert!(
        offenders.is_empty(),
        "場所の警告を組む箇所が `{THE_ONE_ANNOUNCER}` の外にある: {offenders:?}\n\
         `announce` の関数を通すこと。裸のリテラルで組むと、そこだけ言い分けが掛からない",
    );
}

#[test]
fn no_one_builds_a_warning_payload_with_a_struct_literal() {
    let definition = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/search/types.rs");
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    walk(&root, &mut files);
    assert!(
        files.len() > 50,
        "`src` を歩けていない（{}件）。走査が空振りしたのを緑と読まないこと",
        files.len()
    );

    let offenders: Vec<String> = files
        .into_iter()
        .filter(|p| *p != definition)
        .filter(|p| blank_out_noncode(&read_with_strings(p)).contains("IndexWarnPayload {"))
        .map(|p| rel(&p))
        .collect();

    assert!(
        offenders.is_empty(),
        "`IndexWarnPayload` を構造体リテラルで組んでいる: {offenders:?}\n\
         `::place` / `::file` を通すこと。`kind` を取り違えると、場所の警告が\n\
         ファイル単位の警告に押し出されて画面から消える",
    );
}

#[test]
fn no_search_command_returns_a_bare_string_error() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/search/commands.rs");
    let code = blank_out_noncode(&read_with_strings(&path));

    let commands = code.matches("#[tauri::command]").count();
    assert!(
        commands >= 3,
        "`commands.rs` のコマンドが {commands} 件しか見えない。走査が空振りしている"
    );

    let offenders = code.matches(", String>").count();
    assert_eq!(
        offenders, 0,
        "`search` のコマンドが `Err` を裸の `String` で返している（{offenders} 件）。\n\
         `ScreenMessage` を返すこと——刈っていない文言が画面へ出る"
    );
}

fn use_statements(code: &str) -> Vec<String> {
    code.match_indices("use ")
        .map(|(at, _)| {
            let rest = &code[at..];
            let end = rest.find(';').map_or(rest.len(), |i| i + 1);
            rest[..end].replace('\n', " ")
        })
        .collect()
}

#[test]
fn no_caller_hides_the_names_behind_an_alias() {
    const HIDDEN: [&str; 3] = ["IndexStatePayload", "IndexWarnPayload", "EVT_INDEX_STATE"];

    let offenders: Vec<String> = callers()
        .into_iter()
        .filter(|p| {
            let code = blank_out_noncode(&read_with_strings(p));
            use_statements(&code)
                .iter()
                .any(|st| st.contains(" as ") && HIDDEN.iter().any(|h| st.contains(h)))
        })
        .map(|p| rel(&p))
        .collect();

    assert!(
        offenders.is_empty(),
        "状態の名前を別名で隠している: {offenders:?}\n\
         別名にすると綴りの走査が全部素通りする。素の名前で `use` すること",
    );
}
