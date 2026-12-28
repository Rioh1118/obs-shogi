//! ソースコードを検査するテストが、検査を開始するディレクトリ。

// `tests/` のファイルは、1つずつ別のクレートになり、このモジュールの一部だけを使用する。
#![allow(dead_code)]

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
