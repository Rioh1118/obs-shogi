use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use app_lib::kifu::format::KifuFormat;
use app_lib::search::cache::checkpoint;
use app_lib::search::catalog::Catalog;
use app_lib::search::position::position_key::PositionKey;
use app_lib::search::scan::{KifuFile, Scan};
use app_lib::search::store::contents::IndexedFile;
use app_lib::search::store::index_store::{IndexStore, Restart};
use app_lib::search::store::positions::FilePositions;
use app_lib::search::types::IndexState;
use app_lib::storage::DiskStore;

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

fn keys_of(file_id: u32) -> Vec<PositionKey> {
    let mut rng = SEED ^ (file_id as u64).wrapping_mul(0xD6E8_FEB8_6659_FD93);
    let moves = 100 + (splitmix64(&mut rng) % 51) as u32;
    (0..=moves).map(|i| key_at(i, &mut rng)).collect()
}

fn file_of(file_id: u32) -> IndexedFile {
    let mut positions = FilePositions::default();
    for (key, tesuu) in keys_of(file_id).into_iter().zip(0..) {
        positions.push(tesuu, &[], key);
    }
    IndexedFile {
        file_id,
        path: path_of(file_id).into(),
        indexed: true,
        positions,
    }
}

fn kifu_of(file_id: u32) -> KifuFile {
    KifuFile {
        path: PathBuf::from(path_of(file_id)),
        format: KifuFormat::Kif,
        size: 6_000,
        mtime_ms: 1_700_000_000_000 + u64::from(file_id),
    }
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
        store
            .edit(epoch, |contents| contents.add(items))
            .expect("書けない");
        let d = t.elapsed();
        commit += d;
        longest = longest.max(d);
    }
    store.set_state(epoch, IndexState::Ready).expect("書けない");
    let snap = store.snapshot();
    println!(
        "積む（合計）: {:.0}ms  1回の最長: {:.1}ms",
        ms(commit),
        ms(longest)
    );

    let unique = keys_of(n / 2 + 1)[80];
    for (name, key, reps) in [
        ("初期局面（全局に出る）", shared_key(0, 0), 20),
        ("一意な局面", unique, 20_000),
    ] {
        let (hits, us) = per_query_us(reps, || snap.contents().find(key).len());
        println!("引く {name}: {hits}件  {us:.2}µs");
    }
    assert_eq!(
        snap.contents().find(shared_key(0, 0)).len(),
        n as usize,
        "初期局面が全局に当たらない"
    );

    let t = Instant::now();
    let one_more = vec![file_of(n + 1)];
    store
        .edit(epoch, |contents| contents.add(one_more))
        .expect("書けない");
    println!("1局を足す: {:.2}ms", ms(t.elapsed()));
    let t = Instant::now();
    store
        .edit(epoch, |contents| contents.delete(&[1]))
        .expect("書けない");
    println!("1局を消す: {:.2}ms", ms(t.elapsed()));

    let root = Path::new("/bench/library");
    let (mut catalog, _) = Catalog::first(&(1..=n + 1).map(kifu_of).collect::<Vec<_>>());
    catalog.rescanned(&Scan {
        files: (2..=n + 1).map(kifu_of).collect(),
        unreadable: Vec::new(),
        unknown_gaps: false,
    });
    let dir = test_support::dir::temp_dir("index-store-bench");
    let blobs = DiskStore::new(dir.clone());

    let t = Instant::now();
    checkpoint::save(&blobs, root, store.snapshot().contents(), &catalog).expect("置けない");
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
    let (contents, _) = checkpoint::restore(&blobs, root).expect("読み戻せない");
    let again = IndexStore::default();
    again.install_restored(contents);
    println!("読み戻す: {:.0}ms", ms(t.elapsed()));
    assert_eq!(
        again.snapshot().contents().find(unique).len(),
        1,
        "読み戻した索引で一意な局面を引けない"
    );
    let _ = std::fs::remove_dir_all(&dir);
}
