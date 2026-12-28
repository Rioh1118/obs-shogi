use crate::roots;
use crate::roots::rust_files;
use crate::scanning::blank_out_comments;

use std::fs;
use std::path::Path;

const SEPARATORS: [&str; 2] = ["process::id()", "test_support::dir::temp_dir("];

const TRIGGER: &str = "temp_dir()";

#[test]
fn a_temp_dir_name_is_not_shared_between_processes() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut files = roots::production_files();
    files.extend(rust_files(&root.join("tests")));

    let mut offenders = Vec::new();
    let mut scanned = 0;

    for file in &files {
        if file.ends_with("temp_dir_names.rs") {
            continue;
        }
        let raw = fs::read_to_string(file).expect("読めない");
        let text = blank_out_comments(&raw);
        let lines: Vec<&str> = text.lines().collect();
        for (number, line) in lines.iter().enumerate() {
            if !line.contains(TRIGGER) {
                continue;
            }
            scanned += 1;
            let block = lines[number..(number + 5).min(lines.len())].join("\n");
            if !offends(&block) {
                continue;
            }
            offenders.push(format!(
                "{}:{}  {}",
                file.strip_prefix(root).unwrap_or(file).display(),
                number + 1,
                line.trim()
            ));
        }
    }

    assert!(scanned >= 5, "temp_dir() の行を {scanned} 本しか見ていない");

    assert!(
        offenders.is_empty(),
        "一時ディレクトリ名がプロセス間で共有されている:\n{}\n\
         `std::process::id()` を混ぜるか、`test_support` の `temp_dir` を使うこと。",
        offenders.join("\n")
    );
}

#[test]
fn a_known_offender_is_still_caught() {
    let bad = "    let dir = std::env::temp_dir().join(\"obs-shogi-fixed\");";
    let good = "    let dir = std::env::temp_dir().join(format!(\"x-{}\", std::process::id()));";

    assert!(
        offends(bad),
        "固定名を offender と読めていない。separator が引き金と重なっていないか"
    );
    assert!(!offends(good), "正当な綴りを offender と読んでいる");
}

#[test]
fn a_separator_is_not_dead() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut sources = roots::production_files();
    sources.extend(rust_files(&root.join("tests")));

    let corpus: String = sources
        .iter()
        .filter(|p| !p.ends_with("temp_dir_names.rs"))
        .map(|p| fs::read_to_string(p).unwrap_or_default())
        .collect();

    for separator in SEPARATORS {
        assert!(
            corpus.contains(separator),
            "免除の綴りがどこにも無い: {separator}\n\
             置き場が動いたなら綴りを直すこと。死んだ免除は案内を嘘にする。"
        );
    }
}

fn offends(block: &str) -> bool {
    block.contains(TRIGGER) && !SEPARATORS.iter().any(|s| block.contains(s))
}
