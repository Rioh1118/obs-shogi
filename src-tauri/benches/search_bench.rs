use std::convert::Infallible;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use app_lib::search::catalog::{Catalog, CatalogedFile};
use app_lib::search::index::file::index_file;
use app_lib::search::index::parallel::{concurrency, run_in_parallel};
use app_lib::search::position::position_key::{position_key_from_sfen, PositionKey};
use app_lib::search::scan::{scan, KifuFile, Scan};
use app_lib::search::store::contents::{IndexContents, IndexedFile};

const STARTPOS: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

/// `SEARCH_BENCH_ROOT` の棋譜を列挙する。フォルダがない場合は `None` を返す。
fn scanned() -> Option<Vec<KifuFile>> {
    let root = std::env::var_os("SEARCH_BENCH_ROOT").map_or_else(
        || PathBuf::from(env!("HOME")).join("Desktop/temp"),
        PathBuf::from,
    );
    if !root.exists() {
        eprintln!("SKIP: {} does not exist", root.display());
        return None;
    }
    let t = Instant::now();
    let files = scan(&root).expect("走査できない").files;
    println!(
        "\nroot: {}  files: {}  scan: {:.1} ms",
        root.display(),
        files.len(),
        ms(t.elapsed())
    );
    Some(files)
}

fn ms(d: Duration) -> f64 {
    d.as_secs_f64() * 1000.0
}

fn build(files: &[CatalogedFile]) -> IndexContents {
    let mut contents = IndexContents::default();
    contents.add(
        files
            .iter()
            .map(|cataloged| {
                let index = index_file(&cataloged.file);
                IndexedFile {
                    file_id: cataloged.file_id,
                    path: cataloged.file.path.to_string_lossy().into(),
                    indexed: index.indexed,
                    positions: index.positions,
                }
            })
            .collect(),
    );
    contents
}

#[test]
#[ignore = "合否を判定しない測定"]
fn bench_03_full_build() {
    let Some(files) = scanned() else { return };
    let (_, cataloged) = Catalog::first(&files);

    let t = Instant::now();
    let contents = build(&cataloged);
    println!("elapsed: {:.3} ms", ms(t.elapsed()));
    println!("{:?}", contents.files().counts());
}

#[test]
#[ignore = "合否を判定しない測定"]
fn bench_04_search() {
    let Some(files) = scanned() else { return };
    let contents = build(&Catalog::first(&files).1);

    let startpos = position_key_from_sfen(STARTPOS).expect("初期局面");
    for (name, key) in [
        ("startpos", startpos),
        ("miss", PositionKey { z0: 0, z1: 0 }),
    ] {
        const ITERATIONS: u32 = 1_000;
        let t = Instant::now();
        let mut hits = 0;
        for _ in 0..ITERATIONS {
            hits = std::hint::black_box(contents.find(key)).len();
        }
        let us = t.elapsed().as_secs_f64() * 1e6 / f64::from(ITERATIONS);
        println!("{name}: {hits} hits  {us:.3} μs/query");
    }
}

#[test]
#[ignore = "合否を判定しない測定"]
fn bench_07_diff_snapshot() {
    let Some(files) = scanned() else { return };
    let (catalog, _) = Catalog::first(&files);
    let mut modified = files.clone();
    for file in modified.iter_mut().take(10) {
        file.mtime_ms += 1_000;
    }

    for (name, files) in [
        ("same", files.clone()),
        ("10 files removed", files.iter().skip(10).cloned().collect()),
        ("10 files modified", modified),
    ] {
        let mut catalog = catalog.clone();
        let t = Instant::now();
        let (changes, _) = catalog.rescanned(&Scan {
            files,
            unreadable: Vec::new(),
            unknown_gaps: false,
        });
        println!(
            "{name}: {} changes  {:.3} ms",
            changes.len(),
            ms(t.elapsed())
        );
    }
}

#[test]
#[ignore = "合否を判定しない測定"]
fn bench_11_parallel_read() {
    let Some(files) = scanned() else { return };
    let cpus = std::thread::available_parallelism().map_or(1, usize::from);
    println!(
        "available parallelism: {cpus}, concurrency(): {}",
        concurrency()
    );

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("ランタイム");
    let read_all = |limit: usize| {
        let mut read = 0;
        let t = Instant::now();
        let result: Result<(), Infallible> =
            runtime.block_on(run_in_parallel(files.clone(), limit, index_file, |_, _| {
                read += 1;
                Ok(())
            }));
        assert_eq!(result, Ok(()));
        assert_eq!(read, files.len(), "読み終えた数が棋譜の数と合わない");
        t.elapsed()
    };

    let mut limits = vec![1, 2, 4, 8, cpus.saturating_sub(1), cpus, cpus + cpus / 2];
    limits.retain(|limit| *limit > 0);
    limits.sort_unstable();
    limits.dedup();
    let mut base = None;
    for limit in limits {
        let elapsed = ms(read_all(limit).min(read_all(limit)));
        let base = *base.get_or_insert(elapsed);
        println!(
            "  limit {limit:>2}: {elapsed:>8.1} ms  ({:.2}x of limit 1)",
            base / elapsed
        );
    }
}
