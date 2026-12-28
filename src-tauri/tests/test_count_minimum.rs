mod roots;
mod scanning;
use scanning::is_test_attribute;

use std::fs;
use std::path::Path;

const EXPECTED_MIN: usize = 1071;

const DRIFT_ALLOWANCE: usize = 20;

fn count_tests(dir: &Path) -> usize {
    let mut total = 0;
    let entries = fs::read_dir(dir).expect("src/ を読めない");

    for entry in entries {
        let path = entry.expect("ディレクトリの要素を読めない").path();
        if path.is_dir() {
            total += count_tests(&path);
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("rs") {
            continue;
        }
        let source = fs::read_to_string(&path).expect("ソースを読めない");
        total += source
            .lines()
            .filter(|line| is_test_attribute(line))
            .count();
    }

    total
}

fn count_all_tests() -> usize {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    roots::production_roots()
        .iter()
        .map(|root| count_tests(root))
        .sum::<usize>()
        + count_tests(&manifest.join("tests"))
}

#[test]
fn the_number_of_tests_does_not_go_down() {
    let found = count_all_tests();

    assert!(
        found >= EXPECTED_MIN,
        "テストが {} 本減っている（{found} < {EXPECTED_MIN}）。\n\
         消したなら EXPECTED_MIN を下げ、なぜ消したのかをコミットメッセージに書くこと。\n\
         編集スクリプトの巻き添えなら、消えた範囲を復元すること。",
        EXPECTED_MIN - found
    );
}

#[test]
fn the_expected_number_is_kept_up_to_date() {
    let found = count_all_tests();

    assert!(
        found <= EXPECTED_MIN + DRIFT_ALLOWANCE,
        "テストが {} 本増えている（{found} > {}）。\n\
         EXPECTED_MIN を {found} へ上げること。放っておくと、次に消えたときに検出できない。",
        found - EXPECTED_MIN,
        EXPECTED_MIN + DRIFT_ALLOWANCE
    );
}
