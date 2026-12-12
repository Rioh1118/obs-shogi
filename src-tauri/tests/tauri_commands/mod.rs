//! Tauri コマンドを本番のソースから切り出す走査。コマンドの形を見る検査が共有する。
//!
//! **`dead_code` を許す。** 結合テストは1ファイル1クレートで、この module は
//! それぞれに別々にコンパイルされる。どのクレートも使うのは一部だけ。
#![allow(dead_code)]

use crate::roots;
use crate::scanning::blank_out_noncode;

use std::fs;
use std::path::Path;

/// `#[command]` と `#[tauri::command]` の両方。表記はこの crate の中で割れている。
/// **閉じ括弧まで含めない。** Tauri は `#[tauri::command(async)]` や
/// `#[tauri::command(rename_all = "snake_case")]` も正規の書き方として認めており、
/// 完全一致にすると、その形で足されたコマンドが走査から丸ごと消える
pub const ATTRIBUTES: [&str; 2] = ["#[command", "#[tauri::command"];

/// 切り出した1コマンド。
///
/// **写しは1つだけ持つ。** 文字列を残した写しも持たせると、
/// `log::debug!("... validate_under_root ...")` の1行を「検査を呼んだ」と
/// 数える書き方が**書けてしまう**。そう書かれると、ワークスペースを丸ごと
/// 消させない検査が消えても緑で通る。
///
/// 残さなくても困らない。読みたいのは署名と呼び出しだけで、
/// **Rust の署名に文字列リテラルは現れない。**
pub struct Command {
    pub name: String,
    /// 文字列もコメントも潰してある写し
    pub code: String,
}

impl Command {
    /// その名前を**コードとして**呼んでいるか
    pub fn calls(&self, needle: &str) -> bool {
        self.code.contains(needle)
    }
}

/// 属性から**その関数の閉じ括弧まで**を1つのコマンドとして切り出す。
///
/// 次の属性までにすると、あいだに挟まった別の関数の中身が本体に混ざる。
/// 検査をその別の関数が呼んでいるだけで、コマンド側は呼び忘れたまま緑になる。
/// rustfmt が最上位の `}` を列0に置くので、それを終端に使う（構文解析はしない）。
pub fn commands(source: &str) -> Vec<Command> {
    // **属性も終端も、文字列を潰した写しの上で探す。** 素のソースで探すと、
    // 文字列の中の `#[tauri::command` が幻のコマンドを作り、
    // 文字列の中の `\n}` が本体を途中で切る（切った先の検査が見えなくなる）
    let code_only = blank_out_noncode(source);
    let mut marks: Vec<usize> = Vec::new();
    for attribute in ATTRIBUTES {
        let mut from = 0;
        while let Some(at) = code_only[from..].find(attribute) {
            marks.push(from + at);
            from += at + attribute.len();
        }
    }
    marks.sort_unstable();

    let mut found = Vec::new();
    for &start in &marks {
        let end = code_only[start..]
            .find("\n}")
            .map(|at| start + at + 2)
            .unwrap_or(code_only.len());
        let chunk = &code_only[start..end];
        // `pub` / `pub(crate)` / `async` のどれが付いていても名前を取れるようにする
        let name = chunk
            .split("fn ")
            .nth(1)
            .and_then(|rest| {
                rest.split(|c: char| !c.is_alphanumeric() && c != '_')
                    .next()
            })
            .unwrap_or("")
            .to_string();
        found.push(Command {
            name,
            code: chunk.to_string(),
        });
    }
    found
}

/// 本番のソース。**`src/` だけでなく、割った crate も歩く。**
pub fn production_sources() -> Vec<(String, String)> {
    roots::production_roots()
        .iter()
        .flat_map(|r| rust_files(r))
        .collect()
}

fn rust_files(dir: &Path) -> Vec<(String, String)> {
    let mut found = Vec::new();
    for entry in fs::read_dir(dir).expect("ディレクトリを読めない") {
        let path = entry.expect("ディレクトリの項目を読めない").path();
        if path.is_dir() {
            found.extend(rust_files(&path));
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("rs") {
            continue;
        }
        found.push((
            path.to_string_lossy().to_string(),
            fs::read_to_string(&path).expect("ファイルを読めない"),
        ));
    }
    found
}
