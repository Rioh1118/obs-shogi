//! 索引に積む・引く・置く・読み戻すの時間を、合成した棋譜で測る。
//!
//! 実行: `cd src-tauri && INDEX_BENCH_FILES=100000 cargo test --release --test index_store_bench -- --nocapture`
//!
//! 棋譜の数は `INDEX_BENCH_FILES`（既定 1,000）。本番と同じ入口を通す。
//! 全件構築と同じ64局ずつの `IndexStore::update_if_epoch(.., with_files)`、
//! `format::save_checkpoint`、`format::try_restore`、`search_occurrences_by_key`。
//! 棋譜を読む時間は入らない（それは `search_bench.rs`）。
//!
//! 題材は1局 100〜150手、分岐なし。序盤10手は局どうしで局面を共有し
//! （深さ i の局面は 4^i 通りから引く）、11手目以降はほぼ一意。

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant},
};

use app_lib::search::cache::format;
use app_lib::search::position::position_key::PositionKey;
use app_lib::search::read::fs_scan::{snapshot_from_records, FileRecord, KifuKind};
use app_lib::search::store::bucket::{bucketize_entries, FileBucketEntries};
use app_lib::search::store::index_store::IndexStore;
use app_lib::search::store::node_table::NodeTableBuilder;
use app_lib::search::store::snapshot::{IndexState, Restart};
use app_lib::search::types::{FileEntry, Occurrence};
use app_lib::storage::DiskStore;

/// 全件構築が1度に積む棋譜の数。`search/build.rs` の `COMMIT_BATCH` と同じ
const COMMIT_BATCH: u32 = 64;
const SEED: u64 = 42;

fn files() -> u32 {
    std::env::var("INDEX_BENCH_FILES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1_000)
}

fn splitmix64(x: &mut u64) -> u64 {
    *x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = *x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn shared_key(depth: u32, idx: u64) -> PositionKey {
    let mut s = (depth as u64).wrapping_mul(0x2545_F491_4F6C_DD1D) ^ idx.rotate_left(17);
    PositionKey {
        z0: splitmix64(&mut s),
        z1: splitmix64(&mut s),
    }
}

fn key_at(depth: u32, rng: &mut u64) -> PositionKey {
    if depth <= 10 {
        shared_key(depth, splitmix64(rng) % (1u64 << (2 * depth)))
    } else {
        PositionKey {
            z0: splitmix64(rng),
            z1: splitmix64(rng),
        }
    }
}

fn path_of(file_id: u32) -> String {
    format!(
        "/bench/library/dir{:04}/game_{file_id:07}.kif",
        file_id / 500
    )
}

fn entries_of(file_id: u32) -> Vec<(PositionKey, Occurrence)> {
    let mut rng = SEED ^ (file_id as u64).wrapping_mul(0xD6E8_FEB8_6659_FD93);
    let moves = 100 + (splitmix64(&mut rng) % 51) as u32;
    (0..=moves)
        .map(|i| {
            let occ = Occurrence {
                file_id,
                r#gen: 1,
                node_id: i,
            };
            (key_at(i, &mut rng), occ)
        })
        .collect()
}

fn file_of(file_id: u32) -> FileBucketEntries {
    let entries = entries_of(file_id);
    let mut nodes = NodeTableBuilder::new();
    for (_, o) in &entries {
        nodes.push_node(o.node_id, &[]);
    }
    let entry = FileEntry {
        file_id,
        path: path_of(file_id),
        deleted: false,
        indexed: true,
        r#gen: 1,
    };
    (entry, Arc::new(nodes.finish()), bucketize_entries(entries))
}

fn ms(d: Duration) -> f64 {
    d.as_secs_f64() * 1000.0
}

fn per_query_us(reps: u32, f: impl Fn() -> usize) -> (usize, f64) {
    let t = Instant::now();
    let mut hits = 0;
    for _ in 0..reps {
        hits = std::hint::black_box(f());
    }
    (hits, t.elapsed().as_secs_f64() * 1e6 / reps as f64)
}

#[test]
fn index_store_path() {
    let n = files();
    println!("\n========== 索引: {n} 局 ==========");

    let store = IndexStore::default();
    let epoch = store.restart(Restart::Building);
    let mut commit = Duration::ZERO;
    let mut longest = Duration::ZERO;
    for from in (1..=n).step_by(COMMIT_BATCH as usize) {
        let items: Vec<_> = (from..(from + COMMIT_BATCH).min(n + 1))
            .map(file_of)
            .collect();
        let t = Instant::now();
        assert!(store.update_if_epoch(epoch, |s| s.with_files(items)));
        let d = t.elapsed();
        commit += d;
        longest = longest.max(d);
    }
    assert!(store.update_if_epoch(epoch, |s| s.with_state(IndexState::Ready)));
    let snap = store.snapshot();
    let segments = snap.buckets.iter().map(Vec::len).max().unwrap_or(0);
    println!(
        "積む（with_files の合計）: {:.0}ms  1回の最長: {:.1}ms  桶の本数の最大: {segments}",
        ms(commit),
        ms(longest)
    );

    let unique = entries_of(n / 2 + 1)[80].0;
    for (name, key, reps) in [
        ("初期局面（全局に出る）", shared_key(0, 0), 20),
        ("一意な局面", unique, 20_000),
    ] {
        let (hits, us) = per_query_us(reps, || snap.search_occurrences_by_key(key).len());
        println!("引く {name}: {hits}件  {us:.2}µs");
    }
    assert_eq!(
        snap.search_occurrences_by_key(shared_key(0, 0)).len(),
        n as usize,
        "初期局面が全局に当たらない"
    );

    let t = Instant::now();
    store.update(|s| s.with_files(vec![file_of(n + 1)]));
    println!("1局を足す: {:.2}ms", ms(t.elapsed()));
    let t = Instant::now();
    store.update(|s| s.with_tombstones(&[1]));
    println!("1局を消す: {:.2}ms", ms(t.elapsed()));

    let root = Path::new("/bench/library");
    let records: Vec<FileRecord> = (1..=n + 1)
        .map(|f| FileRecord {
            path: PathBuf::from(path_of(f)),
            kind: KifuKind::Kif,
            size: 6_000,
            mtime_ms: 1_700_000_000_000 + f as u128,
        })
        .collect();
    let scan = snapshot_from_records(root, records);
    let path_to_id: HashMap<String, u32> = (2..=n + 1).map(|f| (path_of(f), f)).collect();
    let dir = test_support::dir::temp_dir("index-store-bench");
    let blobs = DiskStore::new(dir.clone());

    let t = Instant::now();
    format::save_checkpoint(&blobs, root, &store.snapshot(), &scan, &path_to_id, n + 2)
        .expect("置けない");
    let size: u64 = std::fs::read_dir(&dir)
        .expect("読めない")
        .filter_map(|e| e.ok()?.metadata().ok())
        .map(|m| m.len())
        .sum();
    println!(
        "置く: {:.0}ms  {:.1}MB",
        ms(t.elapsed()),
        size as f64 / 1_048_576.0
    );
    drop(snap);
    drop(store);

    let t = Instant::now();
    let restored = format::try_restore(&blobs, root).expect("読み戻せない");
    let again = IndexStore::default();
    again.install_restored(
        restored.index.file_table,
        restored.index.node_tables,
        restored.index.buckets,
    );
    println!("読み戻す: {:.0}ms", ms(t.elapsed()));
    assert_eq!(
        again.snapshot().search_occurrences_by_key(unique).len(),
        1,
        "読み戻した索引で一意な局面を引けない"
    );
    let _ = std::fs::remove_dir_all(&dir);
}
