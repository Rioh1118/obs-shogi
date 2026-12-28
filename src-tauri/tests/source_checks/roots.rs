//! ソースコードを検査するテストが、検査を開始するディレクトリ。

use std::path::{Path, PathBuf};

/// アプリの `src/` と、`crates/` の全部のクレートの `src/` を返す。先頭はアプリの `src/` である。
pub fn production_roots() -> Vec<PathBuf> {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut roots = vec![manifest.join("src")];

    if let Ok(entries) = std::fs::read_dir(manifest.join("crates")) {
        let mut found: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path().join("src"))
            .filter(|p| p.is_dir())
            .collect();
        found.sort();
        roots.extend(found);
    }
    roots
}

/// `dir` の中の全部の `.rs` のファイルを、下位のディレクトリも含めて、パスの順に返す。
///
/// # パニック
///
/// ディレクトリを読み取れない場合にパニックを発生させる。検査の対象が0件のまま、検査が合格することを防ぐ。
pub fn rust_files(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let entries =
        std::fs::read_dir(dir).unwrap_or_else(|e| panic!("{} を読み取れない: {e}", dir.display()));
    for entry in entries {
        let path = entry.expect("ディレクトリの項目を読み取れない").path();
        if path.is_dir() {
            found.extend(rust_files(&path));
        } else if path.extension().is_some_and(|e| e == "rs") {
            found.push(path);
        }
    }
    found.sort();
    found
}

/// [`production_roots`] の中の全部の `.rs` のファイルを返す。
pub fn production_files() -> Vec<PathBuf> {
    production_roots()
        .iter()
        .flat_map(|root| rust_files(root))
        .collect()
}

#[test]
fn every_crate_is_walked() {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let roots = production_roots();

    assert!(
        roots.first().is_some_and(|p| p.ends_with("src")),
        "アプリの `src` が一覧に無い"
    );

    let Ok(entries) = std::fs::read_dir(manifest.join("crates")) else {
        return;
    };
    let declared = entries
        .flatten()
        .filter(|e| e.path().join("src").is_dir())
        .count();
    assert_eq!(
        roots.len() - 1,
        declared,
        "crates/ の下に src を持つ crate が {declared} 個あるのに {} 個しか歩いていない",
        roots.len() - 1
    );
    assert!(declared > 0, "crates/ があるのに src を持つ crate が無い");
}
