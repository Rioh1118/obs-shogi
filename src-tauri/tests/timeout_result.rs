mod roots;

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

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

fn sources() -> Vec<PathBuf> {
    roots::production_roots()
        .iter()
        .flat_map(|r| rust_files(r))
        .collect()
}

fn src_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src")
}

const WINDOW: usize = 6;

const EXEMPT: &[&str] = &["registry.shutdown_all()"];

fn timeout_sites() -> Vec<String> {
    let mut sites = Vec::new();

    for path in sources() {
        let source = fs::read_to_string(&path).unwrap_or_default();
        let relative = path.strip_prefix(src_dir()).unwrap_or(&path).to_path_buf();

        for (index, line) in source.lines().enumerate() {
            if line.contains("timeout(") {
                sites.push(format!("{}:{}", relative.display(), index + 1));
            }
        }
    }
    sites
}

#[test]
fn every_exemption_is_actually_used() {
    let (_, used) = scan();
    let dead: Vec<&&str> = EXEMPT.iter().filter(|e| !used.contains(**e)).collect();

    assert!(
        dead.is_empty(),
        "免除が1件も使われていない。その `timeout` を消したなら免除も消すこと。\
         綴りがソースに残っていても、`timeout(` の {WINDOW} 行内に無ければ効いていない:\n{dead:?}"
    );
}

fn scan() -> (Vec<String>, BTreeSet<&'static str>) {
    let mut offenders = Vec::new();
    let mut used = BTreeSet::new();

    for path in sources() {
        let source = fs::read_to_string(&path).unwrap_or_default();
        let lines: Vec<&str> = source.lines().collect();

        for (index, line) in lines.iter().enumerate() {
            if !line.contains("timeout(") {
                continue;
            }
            let relative = path.strip_prefix(src_dir()).unwrap_or(&path);
            let here = format!("{}:{}", relative.display(), index + 1);

            let end = (index + WINDOW).min(lines.len());
            let window = lines[index..end].join("\n");
            if let Some(hit) = EXEMPT.iter().find(|e| window.contains(**e)) {
                used.insert(*hit);
                continue;
            }

            if line.trim_start().starts_with("let _ =") {
                offenders.push(format!("{}  {}", here, line.trim()));
                continue;
            }

            if window.contains(".is_ok()") || window.contains(".is_err()") {
                offenders.push(format!("{}  {}", here, line.trim()));
            }
        }
    }

    (offenders, used)
}

#[test]
fn a_timeout_never_swallows_the_inner_result() {
    let (offenders, _) = scan();

    assert!(
        offenders.is_empty(),
        "`timeout` の戻りを `.is_ok()` / `.is_err()` で見ている。\
         内側の `Result` が捨てられ、失敗が「成功」に化ける。\
         `match` で3分岐にすること:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_scanner_finds_the_timeouts() {
    let hits = timeout_sites().len();

    assert!(hits > 3, "`timeout(` を {hits} 件しか拾えていない");
}
