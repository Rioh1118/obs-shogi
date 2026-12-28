use crate::search::index::file_build::build_file_index;
use crate::search::position::position_key::position_key_from_sfen;
use crate::search::read::fs_scan::{scan_kifu_files, ScanOptions};
use crate::search::store::snapshot::IndexSnapshot;
use crate::search::types::{FileEntry, FileId};
use serde_json::{json, Value};
use std::path::Path;

const GEN: u32 = 1;

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/search_hits.json");
    serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture が読めない"))
        .expect("fixture が JSON でない")
}

fn index_of(files: &serde_json::Map<String, Value>, dir: &Path) -> (IndexSnapshot, Vec<String>) {
    for (name, file) in files {
        let lines: Vec<&str> = file["source"]
            .as_array()
            .expect("source が配列でない")
            .iter()
            .map(|line| line.as_str().expect("行が文字列でない"))
            .collect();
        std::fs::write(dir.join(name), format!("{}\n", lines.join("\n"))).expect("置けない");
    }

    let mut records = scan_kifu_files(dir, &ScanOptions::default())
        .expect("走査できる")
        .files;
    records.sort_by(|a, b| a.path.cmp(&b.path));
    assert_eq!(records.len(), files.len(), "走査が棋譜を拾い落とした");

    let mut names = Vec::new();
    let mut items = Vec::new();
    for (i, record) in records.iter().enumerate() {
        let file_id = FileId::try_from(i + 1).expect("file_id に収まる");
        let name = record
            .path
            .file_name()
            .expect("ファイル名")
            .to_string_lossy()
            .into_owned();
        let built = build_file_index(record, file_id, GEN)
            .unwrap_or_else(|e| panic!("{name} の索引を組めない: {e}"));
        assert!(built.indexed, "{name} の局面が索引に入らない");
        items.push((
            FileEntry {
                file_id,
                path: record.path.to_string_lossy().into_owned(),
                deleted: false,
                indexed: built.indexed,
                r#gen: GEN,
            },
            built.node_table,
            built.by_bucket,
        ));
        names.push(name);
    }
    (IndexSnapshot::default().with_files(items), names)
}

fn hits_of(snapshot: &IndexSnapshot, names: &[String], sfen: &str) -> Value {
    let key = position_key_from_sfen(sfen).unwrap_or_else(|e| panic!("引けない {sfen}: {e:?}"));
    let mut hits: Vec<Value> = snapshot
        .search_occurrences_by_key(key)
        .into_iter()
        .map(|occ| {
            let cursor = snapshot
                .node_tables
                .get(occ.file_id)
                .and_then(|table| table.cursor_lite(occ.node_id))
                .expect("当たりの節が節表に無い");
            let mut hit = serde_json::to_value(&cursor).expect("JSON にできる");
            hit["file"] = json!(names[occ.file_id as usize - 1]);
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
    let (snapshot, names) = index_of(fixture["files"].as_object().expect("files が無い"), &dir);

    let queries = fixture["queries"].as_array().expect("queries が無い");
    assert!(queries.len() > 100, "引く局面が少なすぎる");
    for query in queries {
        let sfen = query["sfen"].as_str().expect("sfen が無い");
        let mut expected = query["hits"].as_array().expect("hits が無い").clone();
        in_order(&mut expected);
        assert_eq!(
            hits_of(&snapshot, &names, sfen),
            Value::Array(expected),
            "{sfen} の当たりが fixture と違う"
        );
    }

    let _ = std::fs::remove_dir_all(&dir);
}
