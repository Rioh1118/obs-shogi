//! `src/` の1つのモジュールの中の、下のモジュールの順序の検査。ファイルの列挙と、`use` の読み取りを隠蔽する。

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::roots::rust_files;
use crate::scanning::{blank_out_noncode, mentions_crate, production_code_of};

pub struct ModuleOrder {
    /// `src/` の直下のモジュールの名前
    pub parent: &'static str,
    /// `parent` の下のモジュール。後のモジュールだけが、前のモジュールを使用できる
    pub order: &'static [&'static str],
    /// テストだけに使用するファイルの名前
    pub test_files: &'static [&'static str],
}

/// テストを除いた、1つのファイルの内容。
pub struct Source {
    pub module: String,
    pub path: PathBuf,
    /// コメントだけを空白に置き換えたコード
    pub code: String,
}

impl Source {
    /// 文字列リテラルとコメントを空白に置き換えたコードを返す。
    pub fn without_literals(&self) -> String {
        blank_out_noncode(&self.code)
    }
}

impl ModuleOrder {
    /// テストを除いた、`parent` の全部のファイルを返す。
    pub fn sources(&self) -> Vec<Source> {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("src")
            .join(self.parent);
        let sources: Vec<_> = rust_files(&dir)
            .into_iter()
            .filter(|path| !self.test_files.iter().any(|name| path.ends_with(name)))
            .map(|path| {
                let source = fs::read_to_string(&path).expect("読めない");
                Source {
                    module: module_of(path.strip_prefix(&dir).expect("ディレクトリの外")),
                    code: production_code_of(&source, &path),
                    path,
                }
            })
            .collect();
        assert!(
            sources.len() > self.order.len(),
            "`{}/` を列挙できていない",
            self.parent
        );
        sources
    }

    /// # パニック
    ///
    /// 前のモジュールが、後のモジュールを使用している場合にパニックを発生させる。
    pub fn assert_followed(&self) {
        let mut used = 0;
        let mut offenders = Vec::new();
        for source in self.sources() {
            if source.module == "mod" {
                continue;
            }
            for other in self.used_modules(&source.without_literals()) {
                used += 1;
                if self.position(&other) > self.position(&source.module) {
                    let path = source.path.display();
                    offenders.push(format!("{path}: {} → {other}", source.module));
                }
            }
        }
        assert!(
            used > self.order.len(),
            "依存を {used} 件しか読み取れていない"
        );
        assert!(
            offenders.is_empty(),
            "前のモジュールが、後のモジュールを使用している:\n{}",
            offenders.join("\n")
        );
    }

    /// `tauri` クレートを使用するモジュールの名前を返す。
    pub fn users_of_tauri(&self) -> BTreeSet<String> {
        self.sources()
            .into_iter()
            .filter(|source| mentions_crate(&source.without_literals(), "tauri"))
            .map(|source| source.module)
            .collect()
    }

    fn used_modules(&self, code: &str) -> BTreeSet<String> {
        code.split(&format!("{}::", self.parent))
            .skip(1)
            .flat_map(|rest| match rest.strip_prefix('{') {
                Some(group) => {
                    let group = group.split(';').next().unwrap_or_default();
                    group.split(',').map(leading_name).collect()
                }
                None => vec![leading_name(rest)],
            })
            .filter(|name| self.order.contains(&name.as_str()))
            .collect()
    }

    fn position(&self, module: &str) -> usize {
        self.order
            .iter()
            .position(|name| *name == module)
            .unwrap_or_else(|| panic!("`{module}` をモジュールの順序に追加すること"))
    }
}

fn module_of(relative: &Path) -> String {
    let first = relative.iter().next().expect("空のパス");
    first.to_string_lossy().trim_end_matches(".rs").to_string()
}

fn leading_name(rest: &str) -> String {
    rest.trim_start()
        .chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect()
}

#[test]
fn the_scanner_reads_single_and_grouped_paths() {
    let order = ModuleOrder {
        parent: "search",
        order: &["scan", "read", "store"],
        test_files: &[],
    };
    let code = "use crate::search::store::segment;\nuse crate::search::{scan, read::content};\n";
    let expected = ["read", "scan", "store"].map(String::from);
    assert_eq!(order.used_modules(code), expected.into());
}
