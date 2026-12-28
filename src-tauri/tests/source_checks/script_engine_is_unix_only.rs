use crate::roots;
use crate::scanning::blank_out_comments;
use std::fs;

const SCRIPT_MODULES: [&str; 2] = ["process::script", "engines::script"];

fn indent(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

fn has_unix_attribute(lines: &[&str], at: usize) -> bool {
    lines[..at]
        .iter()
        .rev()
        .take_while(|line| line.trim_start().starts_with("#["))
        .any(|line| line.contains("unix"))
}

fn ungated_uses(source: &str) -> Vec<usize> {
    let code = blank_out_comments(source);
    let lines: Vec<&str> = code.lines().collect();
    lines
        .iter()
        .enumerate()
        .filter(|(_, line)| SCRIPT_MODULES.iter().any(|name| line.contains(name)))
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
    let found: Vec<String> = roots::production_files()
        .into_iter()
        .flat_map(|path| {
            let source = fs::read_to_string(&path).unwrap_or_default();
            ungated_uses(&source)
                .into_iter()
                .map(move |line| format!("{}:{line}", path.display()))
        })
        .collect();
    assert!(
        found.is_empty(),
        "`#[cfg(unix)]` の無い所でテスト用のエンジンを使っている（`#[cfg(test)]` の前に `#[cfg(unix)]` を置く）:\n{}",
        found.join("\n")
    );
}

#[test]
fn a_use_without_unix_on_the_line_or_an_enclosing_item_is_reported() {
    let ungated =
        "#[cfg(test)]\nmod tests {\n    use crate::engine::process::script::place_script;\n}\n";
    assert_eq!(ungated_uses(ungated), vec![3]);

    let on_the_module = "#[cfg(unix)]\n#[cfg(test)]\nmod tests {\n    use crate::engine::process::script::place_script;\n}\n";
    assert!(ungated_uses(on_the_module).is_empty());

    let on_the_line = "#[cfg(test)]\nmod tests {\n    #[cfg(unix)]\n    use crate::engine::process::script::place_script;\n}\n";
    assert!(ungated_uses(on_the_line).is_empty());

    let on_an_inner_module = "#[cfg(test)]\nmod tests {\n    #[cfg(unix)]\n    mod endings {\n        fn f() {\n            use crate::engine::process::script::place_script;\n        }\n    }\n}\n";
    assert!(ungated_uses(on_an_inner_module).is_empty());
}
