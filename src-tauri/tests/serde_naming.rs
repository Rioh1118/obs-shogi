mod roots;
mod scanning;

use scanning::{blank_out_comments, blank_out_noncode};

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

const EXEMPT: [(&str, &str); 11] = [
    (
        "Fixture",
        "境界に出ない: テストの入力（`#[cfg(test)]` の中で fixture を読むだけ）",
    ),
    ("AppConfig", "保存ファイル: アプリ設定"),
    (
        "EnginePreset",
        "保存ファイル: エンジンプリセットの1件（`engine_presets.json` の `presets`）。既に camelCase だが変えられないことは同じ",
    ),
    ("AnalysisDefaults", "保存ファイル: エンジンプリセットの1件の `analysis`"),
    ("StudyPositionsFile", "保存ファイル: 研究局面"),
    ("StudyPosition", "同上の要素"),
    ("StudyPositionState", "同上の欄"),
    ("ScanSnapshot", "境界に出ない: 検索インデックスのキャッシュ"),
    ("FileRecord", "同上"),
    ("ScanDiff", "同上"),
    ("KifuKind", "同上"),
];

const BASELINE: usize = 21;

const UNTAGGED_ENUM_BASELINE: usize = 2;

#[derive(Debug)]
struct SerdeType {
    file: String,
    name: String,
    attrs: String,
    is_enum: bool,
    carries_data: bool,
}

fn main() {}

fn collect(dir: &Path, out: &mut Vec<SerdeType>) {
    for entry in fs::read_dir(dir).expect("src/ を読めない") {
        let path = entry.expect("エントリを読めない").path();
        if path.is_dir() {
            collect(&path, out);
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("rs") {
            continue;
        }
        let text = fs::read_to_string(&path).expect("ソースを読めない");
        let file = path
            .strip_prefix(env!("CARGO_MANIFEST_DIR"))
            .unwrap_or(&path)
            .to_string_lossy()
            .to_string();
        parse(&file, &text, out);
    }
}

fn parse(file: &str, text: &str, out: &mut Vec<SerdeType>) {
    let readable = blank_out_comments(text);
    let countable = blank_out_noncode(text);
    let lines: Vec<&str> = readable.lines().collect();
    let code_lines: Vec<&str> = countable.lines().collect();
    let mut i = 0;

    while i < lines.len() {
        let line = lines[i].trim();
        if !line.starts_with("#[derive") {
            i += 1;
            continue;
        }

        let derive_end = lines[i..]
            .iter()
            .position(|l| l.trim_end().ends_with(']'))
            .map_or(i, |at| i + at);
        let derive: String = lines[i..=derive_end].join(" ");
        if !(derive.contains("Serialize") || derive.contains("Deserialize")) {
            i = derive_end + 1;
            continue;
        }
        i = derive_end;

        let mut attrs = String::new();
        let mut j = i + 1;
        let mut decl = None;
        while j < lines.len() {
            let s = lines[j].trim();
            if let Some(rest) = s
                .strip_prefix("pub enum ")
                .or_else(|| s.strip_prefix("enum "))
            {
                decl = Some((true, name_of(rest), j));
                break;
            }
            if let Some(rest) = s
                .strip_prefix("pub struct ")
                .or_else(|| s.strip_prefix("struct "))
            {
                decl = Some((false, name_of(rest), j));
                break;
            }
            attrs.push_str(s);
            attrs.push(' ');
            j += 1;
        }

        let Some((is_enum, name, decl_line)) = decl else {
            i += 1;
            continue;
        };

        out.push(SerdeType {
            file: file.to_string(),
            name,
            attrs: attrs.clone(),
            is_enum,
            carries_data: is_enum && enum_carries_data(&code_lines, decl_line),
        });
        i = j + 1;
    }
}

fn name_of(rest: &str) -> String {
    rest.chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect()
}

fn enum_carries_data(lines: &[&str], decl_line: usize) -> bool {
    let mut depth = 0usize;
    let mut started = false;

    for line in &lines[decl_line..] {
        let code = *line;
        for c in code.chars() {
            match c {
                '{' => {
                    depth += 1;
                    started = true;
                }
                '}' => depth = depth.saturating_sub(1),
                _ => {}
            }
        }
        if started && depth == 0 {
            break;
        }
        if std::ptr::eq(*line, lines[decl_line]) {
            continue;
        }
        let trimmed = code.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some(head) = trimmed.split(&['(', '{'][..]).next() {
            let head = head.trim();
            let is_variant = !head.is_empty()
                && head.chars().next().is_some_and(|c| c.is_uppercase())
                && head.chars().all(|c| c.is_alphanumeric() || c == '_');
            if is_variant && (trimmed.contains('(') || trimmed.contains('{')) {
                return true;
            }
        }
    }
    false
}

fn all_types() -> Vec<SerdeType> {
    let mut out = Vec::new();
    for root in roots::production_roots() {
        collect(root.as_path(), &mut out);
    }
    out
}

fn is_exempt(name: &str) -> bool {
    EXEMPT.iter().any(|(n, _)| *n == name)
}

#[test]
fn the_scanner_actually_finds_types() {
    let types = all_types();
    assert!(
        types.len() > 50,
        "走査が型を見つけられていない: {} 件",
        types.len()
    );
    assert!(
        types.iter().any(|t| t.name == "GameSettings"),
        "既知の型を見つけられていない"
    );
    let evaluation_kind = types
        .iter()
        .find(|t| t.name == "EvaluationKind")
        .expect("EvaluationKind が見つからない");
    assert!(evaluation_kind.carries_data);
    let side = types.iter().find(|t| t.name == "Side").expect("Side");
    assert!(!side.carries_data);
}

#[test]
fn a_folded_derive_is_still_scanned() {
    let source = "\
#[derive(
    Debug,
    Clone,
    serde::Serialize,
)]
#[serde(tag = \"type\", rename_all = \"camelCase\")]
pub enum Folded {
    Alpha,
    Beta { some_field: u32 },
}
";
    let mut found = Vec::new();
    parse("<テスト>", source, &mut found);

    let folded = found
        .iter()
        .find(|t| t.name == "Folded")
        .expect("折られた derive の型を拾えていない");
    assert!(folded.carries_data, "値つきのバリアントを見落としている");
    assert!(
        !folded.attrs.contains("rename_all_fields"),
        "見本が想定の形になっていない"
    );
}

#[test]
fn camel_case_violations_only_go_down() {
    let violations: BTreeSet<String> = all_types()
        .into_iter()
        .filter(|t| !is_exempt(&t.name))
        // `#[serde(transparent)]` の型は、フィールドの名前を出力しない。
        .filter(|t| !t.attrs.contains("transparent"))
        .filter(|t| !t.attrs.contains(r#"rename_all = "camelCase""#))
        .map(|t| format!("{}::{}", t.file, t.name))
        .collect();

    assert!(
        violations.len() <= BASELINE,
        "境界の綴りの規則の違反が増えた（{} → {}）。\n\
         新しく線に出す型には `#[serde(rename_all = \"camelCase\")]` を付けること。\n\
         保存ファイルの形か、境界に出ないなら EXEMPT に理由と一緒に。\n\
         いまの違反:\n{}",
        BASELINE,
        violations.len(),
        violations.iter().cloned().collect::<Vec<_>>().join("\n")
    );

    assert_eq!(
        violations.len(),
        BASELINE,
        "違反が {} 件まで減った。BASELINE を {} に下げること",
        violations.len(),
        violations.len()
    );
}

#[test]
fn enum_field_renames_are_never_forgotten_when_tagged() {
    let missing: Vec<String> = all_types()
        .into_iter()
        .filter(|t| t.attrs.contains("tag = "))
        .filter(|t| !t.attrs.contains(r#"rename_all_fields = "camelCase""#))
        .map(|t| format!("{}::{}", t.file, t.name))
        .collect();

    assert!(
        missing.is_empty(),
        "`tag` を付けたら `rename_all_fields = \"camelCase\"` も要る。\n\
         `rename_all` はバリアント名にしか効かない:\n{}",
        missing.join("\n")
    );
}

#[test]
fn untagged_data_enums_only_go_down() {
    let untagged: BTreeSet<String> = all_types()
        .into_iter()
        .filter(|t| t.is_enum && t.carries_data)
        .filter(|t| !is_exempt(&t.name))
        .filter(|t| !t.attrs.contains("tag = "))
        .map(|t| format!("{}::{}", t.file, t.name))
        .collect();

    assert!(
        untagged.len() <= UNTAGGED_ENUM_BASELINE,
        "internally tagged でない値つき enum が増えた（{} → {}）。\n\
         TS 側が判別可能ユニオンにできない:\n{}",
        UNTAGGED_ENUM_BASELINE,
        untagged.len(),
        untagged.iter().cloned().collect::<Vec<_>>().join("\n")
    );

    assert_eq!(
        untagged.len(),
        UNTAGGED_ENUM_BASELINE,
        "{} 件まで減った。UNTAGGED_ENUM_BASELINE を下げること",
        untagged.len()
    );
}

#[test]
fn every_exempt_name_is_a_real_type() {
    let names: BTreeSet<String> = all_types().into_iter().map(|t| t.name).collect();
    let stale: Vec<&str> = EXEMPT
        .iter()
        .map(|(name, _)| *name)
        .filter(|name| !names.contains(*name))
        .collect();
    assert!(
        stale.is_empty(),
        "対象外に並んでいるが、もう無い型: {stale:?}"
    );
}
