//! ソースコードから Tauri コマンドの関数を取得する処理。属性の表記と、関数の終了の位置の判定を隠蔽する。

// `tests/` のファイルは、1つずつ別のクレートになり、このモジュールの一部だけを使用する。
#![allow(dead_code)]

use crate::roots;
use crate::scanning::blank_out_noncode;

use std::fs;
use std::path::Path;

/// Tauri コマンドの属性の先頭の文字列。
///
/// `#[tauri::command(async)]` のように引数がある形式も一致するように、閉じる括弧を含めない。
pub const ATTRIBUTES: [&str; 2] = ["#[command", "#[tauri::command"];

/// 1つの Tauri コマンド。
pub struct Command {
    pub name: String,
    /// 属性から関数の終了までのコード。コメントとリテラルは空白に置き換えている。
    pub code: String,
}

impl Command {
    pub fn calls(&self, needle: &str) -> bool {
        self.code.contains(needle)
    }
}

/// `source` の全部の Tauri コマンドを、記載されている順に返す。
///
/// 関数の終了は、行の先頭の `}` で判定する。`source` は、rustfmt で整形したコードである必要がある。
pub fn commands(source: &str) -> Vec<Command> {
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

/// `production_roots` の中の全部の `.rs` のファイルの、パスと内容を返す。
///
/// # パニック
///
/// ディレクトリまたはファイルを読み取れない場合にパニックを発生させる。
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
