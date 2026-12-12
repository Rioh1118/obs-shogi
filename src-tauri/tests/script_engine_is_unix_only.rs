//! 台本のエンジン（`registry::script`）は sh で動くので Unix にしか無い。使う側も Unix に限らないと、
//! 手元の macOS の検証は通り、CI の Windows のテストでだけコンパイルが落ちる
mod roots;
mod scanning;

use scanning::blank_out_comments;
use std::fs;
use std::path::{Path, PathBuf};

const SCRIPT_MODULE: &str = "registry::script";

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
    found
}

fn indent(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

/// `at` の行のすぐ上に並ぶ属性のどれかが `unix` を含むか
fn has_unix_attribute(lines: &[&str], at: usize) -> bool {
    lines[..at]
        .iter()
        .rev()
        .take_while(|line| line.trim_start().starts_with("#["))
        .any(|line| line.contains("unix"))
}

/// `registry::script` を使う行のうち、その行にも、囲む項目（`mod`・`fn`）にも `unix` の属性が無いものの行番号（1始まり）
fn ungated_uses(source: &str) -> Vec<usize> {
    let code = blank_out_comments(source);
    let lines: Vec<&str> = code.lines().collect();
    lines
        .iter()
        .enumerate()
        .filter(|(_, line)| line.contains(SCRIPT_MODULE))
        .filter(|&(at, line)| {
            if has_unix_attribute(&lines, at) {
                return false;
            }
            let mut depth = indent(line);
            for (above, opener) in lines[..at].iter().enumerate().rev() {
                if depth == 0 {
                    break;
                }
                let opens_item = !opener.trim().is_empty()
                    && indent(opener) < depth
                    && opener.trim_end().ends_with('{');
                if opens_item {
                    if has_unix_attribute(&lines, above) {
                        return false;
                    }
                    depth = indent(opener);
                }
            }
            true
        })
        .map(|(at, _)| at + 1)
        .collect()
}

#[test]
fn every_use_of_the_script_engine_is_limited_to_unix() {
    let found: Vec<String> = roots::production_roots()
        .iter()
        .flat_map(|root| rust_files(root))
        .flat_map(|path| {
            let source = fs::read_to_string(&path).unwrap_or_default();
            ungated_uses(&source)
                .into_iter()
                .map(move |line| format!("{}:{line}", path.display()))
        })
        .collect();
    assert!(
        found.is_empty(),
        "`#[cfg(unix)]` の無い所で台本のエンジンを使っている（`#[cfg(test)]` の前に `#[cfg(unix)]` を置く）:\n{}",
        found.join("\n")
    );
}

#[test]
fn a_use_without_unix_on_the_line_or_an_enclosing_item_is_reported() {
    let ungated =
        "#[cfg(test)]\nmod tests {\n    use crate::engine::registry::script::place_script;\n}\n";
    assert_eq!(ungated_uses(ungated), vec![3]);

    let on_the_module = "#[cfg(unix)]\n#[cfg(test)]\nmod tests {\n    use crate::engine::registry::script::place_script;\n}\n";
    assert!(ungated_uses(on_the_module).is_empty());

    let on_the_line = "#[cfg(test)]\nmod tests {\n    #[cfg(unix)]\n    use crate::engine::registry::script::place_script;\n}\n";
    assert!(ungated_uses(on_the_line).is_empty());

    let on_an_inner_module = "#[cfg(test)]\nmod tests {\n    #[cfg(unix)]\n    mod endings {\n        fn f() {\n            use crate::engine::registry::script::place_script;\n        }\n    }\n}\n";
    assert!(ungated_uses(on_an_inner_module).is_empty());
}
