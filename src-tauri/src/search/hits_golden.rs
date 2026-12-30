use std::path::Path;

use serde_json::{json, Value};

use crate::search::catalog::Catalog;
use crate::search::index::file::index_file;
use crate::search::position::position_key::position_key_from_sfen;
use crate::search::scan::scan;
use crate::search::store::contents::{IndexContents, IndexedFile};

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/search_hits.json");
    serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
        .expect("fixture が JSON でない")
}

fn index_of(files: &serde_json::Map<String, Value>, dir: &Path) -> IndexContents {
    for (name, file) in files {
        let lines: Vec<&str> = file["source"]
            .as_array()
            .expect("source が配列でない")
            .iter()
            .map(|line| line.as_str().expect("行が文字列でない"))
            .collect();
        std::fs::write(dir.join(name), format!("{}\n", lines.join("\n"))).expect("置けない");
    }

    let (_, cataloged) = Catalog::first(&scan(dir).expect("走査できる").files);
    assert_eq!(cataloged.len(), files.len(), "走査が棋譜を拾い落とした");

    let mut contents = IndexContents::default();
    contents.add(
        cataloged
            .into_iter()
            .map(|cataloged| {
                let path = cataloged.file.path.to_string_lossy();
                let index = index_file(&cataloged.file);
                assert!(index.indexed, "{path} の局面が索引に入らない: {index:?}");
                IndexedFile {
                    file_id: cataloged.file_id,
                    path: path.into(),
                    indexed: index.indexed,
                    positions: index.positions,
                }
            })
            .collect(),
    );
    contents
}

fn hits_of(contents: &IndexContents, sfen: &str) -> Value {
    let key = position_key_from_sfen(sfen).unwrap_or_else(|e| panic!("引けない {sfen}: {e:?}"));
    let mut hits: Vec<Value> = contents
        .find(key)
        .iter()
        .map(|occ| {
            let cursor = contents.cursor(occ).expect("当たりの局面の位置が無い");
            let entry = contents.files().get(occ.file_id).expect("棋譜が無い");
            let name = Path::new(&*entry.path).file_name().expect("ファイル名");
            let mut hit = serde_json::to_value(&cursor).expect("JSON にできる");
            hit["file"] = json!(name.to_string_lossy());
            hit
        })
        .collect();
    in_order(&mut hits);
    Value::Array(hits)
}

fn in_order(hits: &mut [Value]) {
    hits.sort_by_key(|hit| {
        (
            hit["file"].as_str().unwrap_or_default().to_owned(),
            hit["tesuu"].as_u64().unwrap_or_default(),
            hit["forkPointers"].to_string(),
        )
    });
}

#[test]
fn every_position_hits_the_same_places() {
    let fixture = fixture();
    let dir = test_support::dir::temp_dir("search-hits-golden");
    let contents = index_of(fixture["files"].as_object().expect("files が無い"), &dir);

    let queries = fixture["queries"].as_array().expect("queries が無い");
    assert!(queries.len() > 100, "引く局面が少なすぎる");
    for query in queries {
        let sfen = query["sfen"].as_str().expect("sfen が無い");
        let mut expected = query["hits"].as_array().expect("hits が無い").clone();
        in_order(&mut expected);
        assert_eq!(
            hits_of(&contents, sfen),
            Value::Array(expected),
            "{sfen} の当たりが fixture と違う"
        );
    }

    let _ = std::fs::remove_dir_all(&dir);
}
