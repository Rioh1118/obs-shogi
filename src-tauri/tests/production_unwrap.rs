mod roots;
mod scanning;

use scanning::{production_code_of, strip_test_modules};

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

fn production_code(path: &Path) -> String {
    production_code_of(&fs::read_to_string(path).unwrap_or_default(), path)
}

fn sources() -> Vec<PathBuf> {
    roots::production_roots()
        .iter()
        .flat_map(|r| rust_files(r))
        .collect()
}

fn anchor(relative: &str) -> PathBuf {
    roots::production_roots()
        .into_iter()
        .map(|r| r.join(relative))
        .find(|p| p.is_file())
        .unwrap_or_else(|| panic!("目印にしているファイルが無い: {relative}"))
}

#[test]
fn production_code_has_no_bare_unwrap() {
    let mut offenders = Vec::new();

    for path in sources() {
        for (number, line) in production_code(&path).lines().enumerate() {
            if line.contains(".unwrap()") {
                offenders.push(format!(
                    "{}:{}  {}",
                    path.display(),
                    number + 1,
                    line.trim()
                ));
            }
        }
    }

    assert!(
        offenders.is_empty(),
        "本番コードに `.unwrap()` がある。理由を書けるなら `.expect(\"理由\")`、\
         書けないなら `?` か `unwrap_or_default()` にすること:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_scanner_still_sees_production_code() {
    let files = sources();
    assert!(files.len() > 10, "{} ファイルしか歩けていない", files.len());

    let total: usize = files.iter().map(|p| production_code(p).len()).sum();
    assert!(total > 100_000, "本番コードが {total} 文字しか残っていない");

    let session = production_code(&anchor("engine/game/session.rs"));
    assert!(
        !session.contains("fn test_runner"),
        "`#[cfg(test)]` の中を落とせていない"
    );
    assert!(
        session.contains("async fn on_tick"),
        "本番の関数まで落としている"
    );

    let storage = production_code(&anchor("storage/mod.rs"));
    assert!(
        storage.contains("pub fn app_cache"),
        "`#[cfg(test)] pub use` の後ろにある本番の宣言まで落としている"
    );
    let root = production_code(&anchor("lib.rs"));
    assert!(
        root.contains("pub mod workspace"),
        "`#[cfg(test)] mod` の後ろにある本番の宣言まで落としている"
    );

    assert!(
        root.contains("pub const CLOSE_TIMEOUT"),
        "コメントの中の `#[cfg(test)]` を item の始まりとして数えている"
    );
}

#[test]
fn the_stripper_drops_the_item_and_nothing_more() {
    let source = "\
#[cfg(test)]
const ALL: &[u8] = &[];
pub enum Real {
    A,
}
";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    assert!(
        !stripped.contains("const ALL"),
        "テスト用の const が残っている"
    );
    assert!(
        stripped.contains("pub enum Real"),
        "後ろの本番コードまで落としている: {stripped:?}"
    );

    let source = "#[cfg(test)]\nuse a::{b, c};\npub fn real() {}\n";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    assert!(!stripped.contains("use a::"), "テスト用の use が残っている");
    assert!(
        stripped.contains("pub fn real"),
        "後ろの本番コードまで落としている: {stripped:?}"
    );

    let source = "#[cfg(test)]\nmod tests {\n    fn t() { x.unwrap(); }\n}\npub fn real() {}\n";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    assert!(!stripped.contains("unwrap"), "塊の中が残っている");
    assert!(stripped.contains("pub fn real"), "塊の後ろまで落としている");

    let source = "let doc = \"https://example.org\"; let x = v.unwrap();\n";
    let kept = production_code_of(source, Path::new("<テスト>"));
    assert!(
        kept.contains("v.unwrap()"),
        "文字列の中の `//` で行を切っている: {kept:?}"
    );

    let source = "pub fn a() {}\n#[cfg(test)]\nmod t {\n}\npub fn b() {}\n";
    let stripped = strip_test_modules(source, Path::new("<テスト>"));
    let at = stripped
        .lines()
        .position(|l| l.contains("pub fn b"))
        .expect("本番の関数が消えている");
    assert_eq!(at, 4, "行番号がずれている: {stripped:?}");
}
