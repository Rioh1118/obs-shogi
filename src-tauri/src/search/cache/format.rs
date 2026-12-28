//! 索引と走査の結果を変換した、キャッシュのバイト列の形式。項目の順序、バージョン、内容の検査を隠蔽する。
//!
//! 形式の約束は次のとおりである。
//!
//! - `CACHE_VERSION` は、バイト列の形式、棋譜から局面を取得する規則、棋譜のパスの表記の組を表す。
//!   復元した索引は、大きさと更新時刻が変わらない棋譜を読み取り直さないで使用する。
//!   バージョンが一致しないキャッシュは、復元を拒否する
//! - `FileId` は、ファイルの表の件数以下である。大きい `FileId` があるキャッシュは、復元を拒否する
//! - 書き込む側は、読み取る側が拒否する出現とノードの表を検出した場合に、書き込みを拒否する

use std::{collections::HashMap, path::Path, path::PathBuf, sync::Arc};

use crate::search::cache::paths::{cache_key, now_ms, root_hash};
use crate::search::cache::wire::*;
use crate::search::position::position_key::PositionKey;
use crate::search::read::fs_scan::{snapshot_from_records, FileRecord, ScanSnapshot};
use crate::search::store::bucket::{empty_bucket_segments, BucketEntries, BucketSegments};
use crate::search::store::compaction::compact_bucket_entries;
use crate::search::store::file_table::FileTable;
use crate::search::store::node_table::NodeTable;
use crate::search::store::node_table::NodeTables;
use crate::search::store::segment::Segment;
use crate::search::store::snapshot::IndexSnapshot;
use crate::search::types::{FileEntry, FileId, Occurrence};
use crate::storage::{self, BlobStore, Codec, Zstd};

const LOG_PREFIX: &str = "[index cache]";

macro_rules! trace {
    ($($t:tt)*) => {
        log::debug!("{} {}", LOG_PREFIX, format_args!($($t)*));
    };
}

macro_rules! info {
    ($($t:tt)*) => {
        log::info!("{} {}", LOG_PREFIX, format_args!($($t)*));
    };
}

macro_rules! err {
    ($($t:tt)*) => {
        log::error!("{} {}", LOG_PREFIX, format_args!($($t)*));
    };
}

const MAGIC: [u8; 8] = *b"OBSIXv01";

const CACHE_VERSION: u32 = 7;

/// キャッシュから復元した索引。`IndexStore::install_restored` に渡す。
///
/// `buckets` のセグメントは、バケットごとに1つ以下で、`PositionKey` の昇順である。
pub struct RestoredIndex {
    pub file_table: FileTable,
    pub node_tables: NodeTables,
    pub buckets: BucketSegments,
}

/// キャッシュから復元した走査の結果。`ProjectManager::install_after_full_build` に渡す。
pub struct RestoredScan {
    pub snapshot: ScanSnapshot,
    pub path_to_id: HashMap<String, FileId>,
    /// 次に登録する棋譜に割り当てる `FileId`
    pub next_file_id: FileId,
}

/// `try_restore` の戻り値。`index` と `scan` は、同じ時点に保存した値である。
pub struct Restored {
    pub index: RestoredIndex,
    pub scan: RestoredScan,
}

struct EncodeCtx<'a> {
    root_dir: &'a Path,
    scan: &'a ScanSnapshot,
    path_to_id: &'a HashMap<String, FileId>,
    next_file_id: FileId,
    ft: &'a FileTable,
    nts: &'a NodeTables,
}

pub struct Checkpoint<'a> {
    pub root_dir: &'a Path,
    pub snapshot: &'a IndexSnapshot,
    pub scan: &'a ScanSnapshot,
    pub path_to_id: &'a HashMap<String, FileId>,
    pub next_file_id: FileId,
}

pub struct IndexCodec<'a> {
    pub root_dir: &'a Path,
}

impl Codec for IndexCodec<'_> {
    type Input<'a> = &'a Checkpoint<'a>;
    type Output = Restored;

    fn encode(&self, v: Self::Input<'_>) -> Result<Vec<u8>, String> {
        let buckets = compact_all_buckets(v.snapshot);

        let mut body = Vec::<u8>::new();
        let ctx = EncodeCtx {
            root_dir: v.root_dir,
            scan: v.scan,
            path_to_id: v.path_to_id,
            next_file_id: v.next_file_id,
            ft: v.snapshot.file_table.as_ref(),
            nts: v.snapshot.node_tables.as_ref(),
        };
        encode_all(&mut body, &ctx, &buckets)?;
        Ok(body)
    }

    fn decode(&self, bytes: Vec<u8>) -> Result<Self::Output, String> {
        decode_all(&bytes, self.root_dir)
    }
}

static CHECKPOINT_WRITER: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

/// 索引と走査の結果を、`store` に1つのキャッシュとして書き込む。同じ `root_dir` の前のキャッシュは置き換える。
///
/// 引数は、全部が同じ時点の値である必要がある。同時に呼び出した場合は、1つずつ順に書き込む。
///
/// # エラー
///
/// 索引の内容が不正な場合と、`store` への書き込みに失敗した場合に返す。どちらの場合も、
/// 呼び出し側がエラーを無視しても原因を確認できるように、リリースビルドでもログに出力する。
pub fn save_checkpoint(
    store: &dyn BlobStore,
    root_dir: &Path,
    snap: &IndexSnapshot,
    scan: &ScanSnapshot,
    path_to_id: &HashMap<String, FileId>,
    next_file_id: FileId,
) -> Result<(), String> {
    trace!("save_checkpoint BEGIN root_dir={}", root_dir.display());
    let _one_writer = CHECKPOINT_WRITER.lock();

    let value = Checkpoint {
        root_dir,
        snapshot: snap,
        scan,
        path_to_id,
        next_file_id,
    };

    storage::save(
        store,
        &Zstd(IndexCodec { root_dir }),
        &cache_key(root_dir),
        &value,
    )
    .map_err(|e| {
        err!("チェックポイントを書けない: {e}");
        e
    })?;

    trace!("save_checkpoint END OK");
    Ok(())
}

/// `store` のキャッシュから、`root_dir` の索引と走査の結果を復元する。
///
/// 復元した内容は、保存した時点のものである。その後の棋譜の変更は、差分の取り込みで適用する。
///
/// # エラー
///
/// キャッシュがない場合、バージョンまたはワークスペースが一致しない場合、内容の検査に合格しない場合に返す。
/// 呼び出し側は、全件を構築する。
pub fn try_restore(store: &dyn BlobStore, root_dir: &Path) -> Result<Restored, String> {
    trace!("try_restore BEGIN root_dir={}", root_dir.display());

    storage::load(store, &Zstd(IndexCodec { root_dir }), &cache_key(root_dir)).map_err(|e| {
        trace!("try_restore FAILED: {e}");
        e
    })
}

fn compact_all_buckets(snap: &IndexSnapshot) -> BucketEntries {
    std::array::from_fn(|b| compact_bucket_entries(&snap.buckets[b], snap.file_table.as_ref()))
}

fn encode_all(w: &mut Vec<u8>, ctx: &EncodeCtx<'_>, buckets: &BucketEntries) -> Result<(), String> {
    w.extend_from_slice(&MAGIC);
    write_u32(w, CACHE_VERSION);
    write_u64(w, now_ms());

    let rh = root_hash(ctx.root_dir);
    w.extend_from_slice(&rh);

    let mut entries: Vec<FileEntry> = ctx.ft.iter_all().map(|(_, e)| e).collect();
    entries.sort_by_key(|e| e.file_id);
    write_u32(w, entries.len() as u32);
    for e in &entries {
        write_u32(w, e.file_id);
        write_u32(w, e.r#gen);
        write_u8(w, if e.deleted { 1 } else { 0 });
        write_u8(w, if e.indexed { 1 } else { 0 });
        write_string(w, &e.path);
    }

    let mut recs: Vec<FileRecord> = ctx.scan.by_path.values().cloned().collect();
    recs.sort_by(|a, b| a.path.cmp(&b.path));
    write_u32(w, recs.len() as u32);
    for r in &recs {
        write_string(w, &r.path.to_string_lossy());
        write_u8(w, kind_to_u8(r.kind));
        write_u64(w, r.size);
        write_u64(w, r.mtime_ms as u64);
    }

    write_u32(w, ctx.next_file_id);
    write_u32(w, ctx.path_to_id.len() as u32);
    for (p, id) in ctx.path_to_id {
        write_string(w, p);
        write_u32(w, *id);
    }

    let mut nt_items: Vec<(FileId, Arc<NodeTable>)> = Vec::new();
    for (i, opt) in ctx.nts.by_id_iter().enumerate() {
        if let Some(nt) = opt {
            nt_items.push((i as u32, nt.clone()));
        }
    }
    write_u32(w, nt_items.len() as u32);
    for (file_id, nt) in nt_items {
        write_u32(w, file_id);
        write_u32(w, nt.nodes.len() as u32);
        write_u32(w, nt.forks.len() as u32);
        for n in &nt.nodes {
            if n.fork_off as usize + n.fork_len as usize > nt.forks.len() {
                return Err(format!(
                    "refusing to write: fork range {}+{} is out of the fork table \
                     for file {file_id} (forks {})",
                    n.fork_off,
                    n.fork_len,
                    nt.forks.len()
                ));
            }
            write_u32(w, n.tesuu);
            write_u32(w, n.fork_off);
            write_u16(w, n.fork_len);
            write_u16(w, 0);
        }
        for f in &nt.forks {
            write_u32(w, f.te);
            write_u32(w, f.fork_index);
        }
    }

    for (b, v) in buckets.iter().enumerate() {
        write_u32(w, v.len() as u32);
        let mut prev: Option<PositionKey> = None;
        for (k, occ) in v {
            if k.bucket() as usize != b {
                return Err(format!(
                    "refusing to write: key belongs to bucket {} but is in {b}",
                    k.bucket()
                ));
            }
            if prev.is_some_and(|p| *k < p) {
                return Err(format!("refusing to write: bucket {b} is not sorted"));
            }
            prev = Some(*k);

            let nodes = match ctx.nts.get(occ.file_id) {
                Some(nt) => nt.nodes.len(),
                None => {
                    return Err(format!(
                        "refusing to write: file {} has occurrences but no node table",
                        occ.file_id
                    ))
                }
            };
            if occ.node_id as usize >= nodes {
                return Err(format!(
                    "refusing to write: node_id {} is out of range for file {} (nodes {nodes})",
                    occ.node_id, occ.file_id
                ));
            }

            write_u64(w, k.z0);
            write_u64(w, k.z1);
            write_u32(w, occ.file_id);
            write_u32(w, occ.r#gen);
            write_u32(w, occ.node_id);
        }
    }

    Ok(())
}

fn checked_file_id(file_id: FileId, ft_len: usize) -> Result<FileId, String> {
    if file_id as usize > ft_len {
        return Err(format!("bad file_id: {file_id} (file_table len {ft_len})"));
    }
    Ok(file_id)
}

mod min_bytes {
    pub(super) const FILE_ENTRY: usize = 4 + 4 + 1 + 1 + 4;
    pub(super) const FILE_RECORD: usize = 4 + 1 + 8 + 8;
    pub(super) const PATH_TO_ID: usize = 4 + 4;
    pub(super) const NODE_TABLE: usize = 4 + 4 + 4;
    pub(super) const NODE: usize = 4 + 4 + 2 + 2;
    pub(super) const FORK: usize = 4 + 4;
    pub(super) const OCCURRENCE: usize = 8 + 8 + 4 + 4 + 4;
}

fn decode_all(bytes: &[u8], root_dir: &Path) -> Result<Restored, String> {
    let mut r = Reader::new(bytes);

    let magic = r.read_fixed::<8>()?;
    if magic != MAGIC {
        return Err("bad magic".to_string());
    }

    let ver = r.read_u32()?;
    if ver != CACHE_VERSION {
        return Err(format!("bad version: {ver}"));
    }

    let _created_ms = r.read_u64()?;

    let saved_root_hash = r.read_fixed::<32>()?;
    let expect = root_hash(root_dir);
    if saved_root_hash != expect {
        return Err("root hash mismatch (different project root)".to_string());
    }
    let ft_len = r.read_len(min_bytes::FILE_ENTRY)?;
    let mut ft = FileTable::default();
    for _ in 0..ft_len {
        let file_id = checked_file_id(r.read_u32()?, ft_len)?;
        let gen_val = r.read_u32()?;
        let deleted = r.read_u8()? != 0;
        let indexed = r.read_u8()? != 0;
        let path = r.read_string()?;
        ft.upsert(FileEntry {
            file_id,
            r#gen: gen_val,
            deleted,
            indexed,
            path,
        });
    }

    let rec_len = r.read_len(min_bytes::FILE_RECORD)?;
    let mut records: Vec<FileRecord> = Vec::with_capacity(rec_len);
    for _ in 0..rec_len {
        let path = PathBuf::from(r.read_string()?);
        let kind = u8_to_kind(r.read_u8()?)?;
        let size = r.read_u64()?;
        let mtime_ms = r.read_u64()? as u128;
        records.push(FileRecord {
            path,
            kind,
            size,
            mtime_ms,
        });
    }

    let scan = snapshot_from_records(root_dir, records);

    let next_file_id = r.read_u32()?;
    let map_len = r.read_len(min_bytes::PATH_TO_ID)?;
    let mut path_to_id = HashMap::with_capacity(map_len);
    for _ in 0..map_len {
        let p = r.read_string()?;
        let id = checked_file_id(r.read_u32()?, ft_len)?;
        path_to_id.insert(p, id);
    }

    let nt_len = r.read_len(min_bytes::NODE_TABLE)?;
    let mut nts = NodeTables::default();
    let mut prev_nt_file_id: Option<FileId> = None;
    for _ in 0..nt_len {
        let file_id = checked_file_id(r.read_u32()?, ft_len)?;
        if let Some(prev) = prev_nt_file_id {
            if file_id <= prev {
                return Err(format!("node table file_id {file_id} is not after {prev}"));
            }
        }
        prev_nt_file_id = Some(file_id);
        let nodes_len = r.read_len(min_bytes::NODE)?;
        let forks_len = r.read_len(min_bytes::FORK)?;

        let mut nt = NodeTable::empty();
        nt.nodes.reserve(nodes_len);
        nt.forks.reserve(forks_len);

        for _ in 0..nodes_len {
            let tesuu = r.read_u32()?;
            let fork_off = r.read_u32()?;
            let fork_len = r.read_u16()?;
            let _pad = r.read_u16()?;

            if fork_off as usize + fork_len as usize > forks_len {
                return Err(format!(
                    "fork range {fork_off}+{fork_len} is out of the fork table \
                     for file {file_id} (forks {forks_len})"
                ));
            }

            nt.nodes.push(crate::search::store::node_table::NodeCursor {
                tesuu,
                fork_off,
                fork_len,
            });
        }
        for _ in 0..forks_len {
            let te = r.read_u32()?;
            let fork_index = r.read_u32()?;
            nt.forks
                .push(crate::search::store::node_table::ForkPtr { te, fork_index });
        }

        nts.upsert(file_id, Arc::new(nt));
    }

    let mut buckets: BucketSegments = empty_bucket_segments();
    let mut total_bucket_entries = 0usize;
    for (b, bucket) in buckets.iter_mut().enumerate() {
        let n = r.read_len(min_bytes::OCCURRENCE)?;
        let mut v = Segment::with_capacity(n);
        let mut prev: Option<PositionKey> = None;
        for _ in 0..n {
            let z0 = r.read_u64()?;
            let z1 = r.read_u64()?;
            let file_id = checked_file_id(r.read_u32()?, ft_len)?;
            let gen_val = r.read_u32()?;
            let node_id = r.read_u32()?;

            let key = PositionKey { z0, z1 };
            if key.bucket() as usize != b {
                return Err(format!(
                    "key belongs to bucket {} but was stored in {b}",
                    key.bucket()
                ));
            }
            if prev.is_some_and(|p| key < p) {
                return Err(format!("bucket {b} is not sorted"));
            }
            prev = Some(key);

            let nodes = match nts.get(file_id) {
                Some(nt) => nt.nodes.len(),
                None => return Err(format!("file {file_id} has occurrences but no node table")),
            };
            if node_id as usize >= nodes {
                return Err(format!(
                    "node_id {node_id} is out of range for file {file_id} (nodes {nodes})"
                ));
            }

            v.push_sorted(
                key,
                Occurrence {
                    file_id,
                    r#gen: gen_val,
                    node_id,
                },
            );
        }
        total_bucket_entries += n;
        if !v.is_empty() {
            *bucket = vec![Arc::new(v)];
        }
    }
    let nt_some: usize = nts.by_id_iter().filter(|x| x.is_some()).count();

    info!(
    "restored stats: file_table_len={} node_tables_some={} scan_paths={} path_to_id_len={} next_file_id={} bucket_entries_total={}",
    ft.len(),
    nt_some,
    scan.by_path.len(),
    path_to_id.len(),
    next_file_id,
    total_bucket_entries,
);

    Ok(Restored {
        index: RestoredIndex {
            file_table: ft,
            node_tables: nts,
            buckets,
        },
        scan: RestoredScan {
            snapshot: scan,
            path_to_id,
            next_file_id,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::read::fs_scan::KifuKind;
    use crate::search::store::bucket::empty_buckets;

    #[test]
    fn an_index_written_by_an_older_version_cannot_be_read() {
        let mut blob = Vec::new();
        blob.extend_from_slice(&MAGIC);
        write_u32(&mut blob, CACHE_VERSION - 1);

        let Err(err) = decode_all(&blob, Path::new("/tmp")) else {
            panic!("前の版の索引を読んでしまった");
        };
        assert!(err.contains("bad version"), "理由が版でない: {err}");
    }

    #[test]
    fn the_current_version_passes_the_version_check() {
        let mut blob = Vec::new();
        blob.extend_from_slice(&MAGIC);
        write_u32(&mut blob, CACHE_VERSION);

        let Err(err) = decode_all(&blob, Path::new("/tmp")) else {
            panic!("本体が無いので失敗するはず");
        };
        assert!(!err.contains("bad version"), "今の版が弾かれている: {err}");
    }

    const LATEST_RETIRED_CACHE_VERSION: u32 = 6;

    #[test]
    fn superseded_versions_are_never_accepted_again() {
        const _: () = assert!(
            CACHE_VERSION == LATEST_RETIRED_CACHE_VERSION + 1,
            "`CACHE_VERSION` と `LATEST_RETIRED_CACHE_VERSION` は一緒に動かすこと"
        );

        for old in 1..=LATEST_RETIRED_CACHE_VERSION {
            let mut blob = MAGIC.to_vec();
            write_u32(&mut blob, old);

            let Err(err) = decode_all(&blob, Path::new("/tmp")) else {
                panic!("版 {old} が書いた索引を読んでしまった");
            };
            assert!(
                err.contains("bad version"),
                "版 {old}: 理由が版でない: {err}"
            );
        }
    }

    #[test]
    fn an_index_written_by_a_newer_version_cannot_be_read() {
        let root = Path::new("/tmp/obs-shogi-newer");
        let scan = snapshot_from_records(root, Vec::new());
        let mut blob = Vec::new();
        encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &HashMap::new(),
                next_file_id: 1,
                ft: &FileTable::default(),
                nts: &NodeTables::default(),
            },
            &empty_buckets(),
        )
        .expect("書けない");
        let Ok(_) = decode_all(&blob, root) else {
            panic!("版を書き換える前の blob が読めない");
        };

        let version_at = MAGIC.len();
        blob[version_at..version_at + 4].copy_from_slice(&(CACHE_VERSION + 1).to_le_bytes());

        let Err(err) = decode_all(&blob, root) else {
            panic!("後の版が書いた索引を読んでしまった");
        };
        assert!(err.contains("bad version"), "理由が版でない: {err}");
    }

    #[test]
    fn a_file_that_is_not_an_index_cannot_be_read() {
        let mut blob = b"PK\x03\x04....".to_vec();
        write_u32(&mut blob, CACHE_VERSION);

        let Err(err) = decode_all(&blob, Path::new("/tmp")) else {
            panic!("索引でないファイルを読んでしまった");
        };
        assert!(err.contains("bad magic"), "理由が magic でない: {err}");
    }

    #[test]
    fn an_index_built_for_another_project_cannot_be_read() {
        let mut blob = header_for(Path::new("/tmp/project-a"));
        write_u32(&mut blob, 0);

        let Err(err) = decode_all(&blob, Path::new("/tmp/project-b")) else {
            panic!("別のプロジェクトの索引を読んでしまった");
        };
        assert!(err.contains("root hash"), "理由が root hash でない: {err}");
    }

    fn header_for(root_dir: &Path) -> Vec<u8> {
        let mut blob = Vec::new();
        blob.extend_from_slice(&MAGIC);
        write_u32(&mut blob, CACHE_VERSION);
        write_u64(&mut blob, 0);
        blob.extend_from_slice(&root_hash(root_dir));
        blob
    }

    #[test]
    fn a_file_id_from_a_corrupt_cache_cannot_decide_how_much_to_allocate() {
        let root = Path::new("/tmp");
        let mut blob = header_for(root);
        write_u32(&mut blob, 1);
        write_u32(&mut blob, u32::MAX);
        write_u32(&mut blob, 0);
        write_u8(&mut blob, 0);
        write_string(&mut blob, "a.kif");

        let Err(err) = decode_all(&blob, root) else {
            panic!("壊れた file_id を受け入れてしまった");
        };
        assert!(err.contains("bad file_id"), "理由が file_id でない: {err}");
    }

    #[test]
    fn a_corrupt_length_cannot_decide_how_much_to_allocate() {
        let root = Path::new("/tmp");

        let prefixes: [(&str, usize); 5] = [
            ("file_table", 0),
            ("scan_records", 1),
            ("path_to_id", 2),
            ("node_tables", 3),
            ("buckets", 4),
        ];
        for (label, zeros_before) in prefixes {
            let mut blob = header_for(root);
            for i in 0..zeros_before {
                write_u32(&mut blob, 0);
                if i == 1 {
                    write_u32(&mut blob, 1);
                }
            }
            write_u32(&mut blob, u32::MAX);

            let Err(err) = decode_all(&blob, root) else {
                panic!("{label}: 壊れた長さを受け入れてしまった");
            };
            assert!(
                err.contains("bad length"),
                "{label}: 理由が長さでない: {err}"
            );
        }

        for (label, forks_broken) in [("nodes_len", false), ("forks_len", true)] {
            let mut blob = header_for(root);
            write_u32(&mut blob, 0);
            write_u32(&mut blob, 0);
            write_u32(&mut blob, 1);
            write_u32(&mut blob, 0);
            write_u32(&mut blob, 1);
            write_u32(&mut blob, 0);
            write_u32(&mut blob, if forks_broken { 0 } else { u32::MAX });
            write_u32(&mut blob, if forks_broken { u32::MAX } else { 0 });

            let Err(err) = decode_all(&blob, root) else {
                panic!("{label}: 壊れた長さを受け入れてしまった");
            };
            assert!(
                err.contains("bad length"),
                "{label}: 理由が長さでない: {err}"
            );
        }
    }

    #[test]
    fn every_kifu_kind_survives_a_round_trip() {
        for kind in [KifuKind::Kif, KifuKind::Ki2, KifuKind::Csa, KifuKind::Jkf] {
            let back = u8_to_kind(kind_to_u8(kind)).expect("読み戻せない");
            assert_eq!(back, kind, "{kind:?} の綴りと読みが対になっていない");
        }
    }

    #[test]
    fn no_min_bytes_estimate_is_larger_than_what_is_written() {
        let root = Path::new("/tmp");

        type Write = dyn Fn(&mut Vec<u8>);
        let cases: [(&str, &Write, &Write); 7] = [
            ("FILE_ENTRY", &|_b: &mut Vec<u8>| {}, &|b: &mut Vec<u8>| {
                write_u32(b, 0);
                write_u32(b, 0);
                write_u8(b, 0);
                write_u8(b, 0);
                write_u32(b, 0);
            }),
            (
                "FILE_RECORD",
                &|b: &mut Vec<u8>| write_u32(b, 0),
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u8(b, 1);
                    write_u64(b, 0);
                    write_u64(b, 0);
                },
            ),
            (
                "PATH_TO_ID",
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 1);
                },
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                },
            ),
            (
                "NODE_TABLE",
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                },
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 0);
                },
            ),
            (
                "NODE",
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                },
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u16(b, 0);
                    write_u16(b, 0);
                },
            ),
            (
                "FORK",
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                    write_u32(b, 0);
                },
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                },
            ),
            (
                "OCCURRENCE",
                &|b: &mut Vec<u8>| {
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                    write_u32(b, 1);
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u16(b, 0);
                    write_u16(b, 0);
                },
                &|b: &mut Vec<u8>| {
                    write_u64(b, 0);
                    write_u64(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 0);
                    write_u32(b, 0);
                },
            ),
        ];

        for (label, prefix, one_item) in cases {
            let mut blob = header_for(root);
            prefix(&mut blob);
            write_u32(&mut blob, 1);
            one_item(&mut blob);

            match decode_all(&blob, root) {
                Err(e) if e.contains("unexpected eof") => {}
                Err(e) if e.contains("bad length") => {
                    panic!("{label}: 実際に書かれる最小より大きく見積もっている: {e}")
                }
                Err(e) => panic!("{label}: 想定しない理由で失敗した: {e}"),
                Ok(_) => panic!("{label}: 後続の節が無いのに読めてしまった"),
            }
        }
    }

    #[test]
    fn an_index_of_a_realistic_size_can_be_read_back() {
        use crate::search::store::node_table::NodeTableBuilder;
        use crate::search::types::ForkPointer;

        const FILES: u32 = 300;
        const NODES_PER_FILE: u32 = 40;
        const OCCS: u32 = 4_000;

        let root = Path::new("/tmp/obs-shogi-realistic");

        let path_of = |i: u32| format!("dir{}/kifu-{i}.kif", i % 17);

        let mut ft = FileTable::default();
        let mut path_to_id: HashMap<String, FileId> = HashMap::new();
        let mut records: Vec<FileRecord> = Vec::new();
        let mut nts = NodeTables::default();

        for i in 1..=FILES {
            ft.upsert(FileEntry {
                file_id: i,
                path: path_of(i),
                deleted: false,
                indexed: true,
                r#gen: 1,
            });
            path_to_id.insert(path_of(i), i);
            records.push(FileRecord {
                path: root.join(path_of(i)),
                kind: KifuKind::Kif,
                size: 4096,
                mtime_ms: 1_700_000_000_000,
            });

            let mut b = NodeTableBuilder::new();
            for n in 0..NODES_PER_FILE {
                let path: Vec<ForkPointer> = (0..(n % 3))
                    .map(|f| ForkPointer {
                        te: f,
                        fork_index: f,
                    })
                    .collect();
                b.push_node(n, &path);
            }
            nts.upsert(i, Arc::new(b.finish()));
        }

        let mut buckets: BucketEntries = empty_buckets();
        for i in 0..OCCS {
            let z0 = u64::from(i).wrapping_mul(0x9E37_79B9_7F4A_7C15);
            let key = PositionKey { z0, z1: !z0 };
            buckets[key.bucket() as usize].push((
                key,
                Occurrence {
                    file_id: (i % FILES) + 1,
                    r#gen: 1,
                    node_id: i % NODES_PER_FILE,
                },
            ));
        }
        for b in buckets.iter_mut() {
            b.sort_by_key(|(k, _)| *k);
        }
        let written: usize = buckets.iter().map(Vec::len).sum();

        let mut blob = Vec::new();
        encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &snapshot_from_records(root, records),
                path_to_id: &path_to_id,
                next_file_id: FILES + 1,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect("書けない");

        let Ok(back) = decode_all(&blob, root) else {
            panic!("本物の大きさの索引を読み戻せない（min_bytes を大きく見積もっている）");
        };
        assert_eq!(back.index.file_table.len(), FILES as usize);
        assert_eq!(back.scan.snapshot.by_path.len(), FILES as usize);
        assert_eq!(back.scan.path_to_id.len(), FILES as usize);
        assert_eq!(
            back.index
                .buckets
                .iter()
                .flatten()
                .map(|seg| seg.len())
                .sum::<usize>(),
            written,
            "出現が欠けた"
        );
        assert_eq!(
            back.index
                .node_tables
                .by_id_iter()
                .filter(|x| x.is_some())
                .count(),
            FILES as usize
        );
    }

    #[test]
    fn what_is_written_to_the_cache_is_what_is_read_back() {
        use crate::search::store::node_table::{ForkPtr, NodeCursor};

        let root = Path::new("/tmp/obs-shogi-roundtrip");

        let mut ft = FileTable::default();
        for (file_id, path, deleted, indexed) in [
            (1u32, "a.kif", false, true),
            (2u32, "変化.ki2", true, false),
        ] {
            ft.upsert(FileEntry {
                file_id,
                path: path.to_owned(),
                deleted,
                indexed,
                r#gen: file_id + 40,
            });
        }

        let mut nt = NodeTable::empty();
        nt.nodes.push(NodeCursor {
            tesuu: 7,
            fork_off: 0,
            fork_len: 2,
        });
        nt.nodes.push(NodeCursor {
            tesuu: 9,
            fork_off: 2,
            fork_len: 0,
        });
        nt.forks.push(ForkPtr {
            te: 3,
            fork_index: 0,
        });
        nt.forks.push(ForkPtr {
            te: 5,
            fork_index: 1,
        });
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));
        {
            let mut nt2 = NodeTable::empty();
            nt2.nodes.push(NodeCursor {
                tesuu: 0,
                fork_off: 0,
                fork_len: 0,
            });
            nt2.nodes.push(NodeCursor {
                tesuu: 1,
                fork_off: 0,
                fork_len: 0,
            });
            nts.upsert(2, Arc::new(nt2));
        }

        let records = vec![
            FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-roundtrip/a.kif"),
                kind: KifuKind::Kif,
                size: 4096,
                mtime_ms: 1_700_000_000_000,
            },
            FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-roundtrip/変化.ki2"),
                kind: KifuKind::Ki2,
                size: 77,
                mtime_ms: 1_700_000_000_001,
            },
        ];
        let scan = snapshot_from_records(root, records);

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32), ("変化.ki2".to_owned(), 2u32)]
                .into_iter()
                .collect();

        let k1 = PositionKey {
            z0: 0x1100_0000_0000_0000,
            z1: 0x2222,
        };
        let k2 = PositionKey {
            z0: 0x2200_0000_0000_0000,
            z1: 0x3333,
        };
        assert_ne!(k1.bucket(), k2.bucket(), "題材が同じ桶に落ちている");

        let mut buckets: BucketEntries = empty_buckets();
        buckets[k1.bucket() as usize].push((
            k1,
            Occurrence {
                file_id: 1,
                r#gen: 41,
                node_id: 0,
            },
        ));
        buckets[k2.bucket() as usize].push((
            k2,
            Occurrence {
                file_id: 2,
                r#gen: 42,
                node_id: 1,
            },
        ));

        let mut blob = Vec::new();
        encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 3,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect("書けない");

        let Ok(back) = decode_all(&blob, root) else {
            panic!("書いたものを読み戻せない");
        };

        assert_eq!(back.scan.next_file_id, 3);
        assert_eq!(back.scan.path_to_id, path_to_id);

        for file_id in [1u32, 2] {
            let before = ft.get(file_id).expect("元のファイル表に無い");
            let after = back
                .index
                .file_table
                .get(file_id)
                .expect("読み戻せていない");
            assert_eq!(after, before, "file_id={file_id}");
        }

        for (key, rec) in &scan.by_path {
            let after = back
                .scan
                .snapshot
                .by_path
                .get(key)
                .expect("走査結果が欠けた");
            assert_eq!(
                (after.kind, after.size, after.mtime_ms),
                (rec.kind, rec.size, rec.mtime_ms),
                "{:?}",
                rec.path
            );
        }

        let after_nt = back.index.node_tables.get(1).expect("ノード表が欠けた");
        assert_eq!(
            after_nt
                .nodes
                .iter()
                .map(|n| (n.tesuu, n.fork_off, n.fork_len))
                .collect::<Vec<_>>(),
            vec![(7, 0, 2), (9, 2, 0)],
        );
        assert_eq!(
            after_nt
                .forks
                .iter()
                .map(|f| (f.te, f.fork_index))
                .collect::<Vec<_>>(),
            vec![(3, 0), (5, 1)],
        );

        let row = |(k, o): (PositionKey, Occurrence)| (k.z0, k.z1, o.file_id, o.r#gen, o.node_id);
        let written: Vec<_> = buckets.iter().flatten().copied().map(row).collect();
        let read: Vec<_> = back
            .index
            .buckets
            .iter()
            .flatten()
            .flat_map(|seg| seg.iter_entries())
            .map(row)
            .collect();
        assert_eq!(read, written);
    }
    #[test]
    fn a_bucket_that_is_out_of_order_or_in_the_wrong_place_is_neither_written_nor_read() {
        let root = Path::new("/tmp/obs-shogi-bucket-guard");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });
        let mut nt = NodeTable::empty();
        nt.nodes.push(crate::search::store::node_table::NodeCursor {
            tesuu: 0,
            fork_off: 0,
            fork_len: 0,
        });
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();

        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-bucket-guard/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );
        let ctx = || EncodeCtx {
            root_dir: root,
            scan: &scan,
            path_to_id: &path_to_id,
            next_file_id: 2,
            ft: &ft,
            nts: &nts,
        };
        let encode = |buckets: &BucketEntries| {
            let mut blob = Vec::new();
            encode_all(&mut blob, &ctx(), buckets).expect("書けない");
            blob
        };
        let occ = Occurrence {
            file_id: 1,
            r#gen: 1,
            node_id: 0,
        };

        let lo = PositionKey {
            z0: 0x1100_0000_0000_0001,
            z1: 0,
        };
        let hi = PositionKey {
            z0: 0x1100_0000_0000_0009,
            z1: 0,
        };
        assert_eq!(lo.bucket(), hi.bucket(), "題材が同じ桶に落ちていない");

        let mut buckets: BucketEntries = empty_buckets();
        buckets[lo.bucket() as usize].push((lo, occ));
        buckets[hi.bucket() as usize].push((hi, occ));
        let good = encode(&buckets);
        assert!(decode_all(&good, root).is_ok(), "正しい桶を弾いている");

        let mut bad: BucketEntries = empty_buckets();
        bad[hi.bucket() as usize + 1].push((hi, occ));
        let mut blob = Vec::new();
        match encode_all(&mut blob, &ctx(), &bad) {
            Ok(()) => panic!("別の桶に置かれた鍵を書いてしまった"),
            Err(e) => assert!(
                e.contains("key belongs to bucket"),
                "別の検査で落ちている: {e}"
            ),
        }

        let z0_hits = good
            .windows(8)
            .filter(|w| *w == hi.z0.to_le_bytes())
            .count();
        assert_eq!(z0_hits, 1, "鍵の並びが blob に {z0_hits} 箇所ある");
        let z0_at = good
            .windows(8)
            .position(|w| w == hi.z0.to_le_bytes())
            .expect("鍵が blob に載っている");

        let mut swapped = good.clone();
        swapped[z0_at + 7] ^= 0x01;
        match decode_all(&swapped, root) {
            Ok(_) => panic!("桶からはみ出た鍵を読んでしまった"),
            Err(e) => assert!(
                e.contains("key belongs to bucket"),
                "別の検査で落ちている: {e}"
            ),
        }

        let mut unsorted = good.clone();
        unsorted[z0_at] = 0x00;
        match decode_all(&unsorted, root) {
            Ok(_) => panic!("並びが崩れた桶を読んでしまった"),
            Err(e) => assert!(e.contains("is not sorted"), "別の検査で落ちている: {e}"),
        }
    }

    #[test]
    fn occurrences_without_a_node_table_are_neither_written_nor_read() {
        let root = Path::new("/tmp/obs-shogi-no-nt");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });
        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();
        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-no-nt/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );

        let key = PositionKey {
            z0: 0x5500_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[key.bucket() as usize].push((
            key,
            Occurrence {
                file_id: 1,
                r#gen: 1,
                node_id: 0,
            },
        ));

        let nts = NodeTables::default();
        let mut blob = Vec::new();
        let err = encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect_err("節表の無い出現を書いてしまった");
        assert!(
            err.contains("has occurrences but no node table"),
            "断った理由が違う: {err}"
        );

        let mut nt = NodeTable::empty();
        nt.nodes.push(crate::search::store::node_table::NodeCursor {
            tesuu: 0,
            fork_off: 0,
            fork_len: 0,
        });
        let mut with_nt = NodeTables::default();
        with_nt.upsert(1, Arc::new(nt));

        let mut good = Vec::new();
        encode_all(
            &mut good,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &with_nt,
            },
            &buckets,
        )
        .expect("書けない");
        assert!(decode_all(&good, root).is_ok(), "正しい blob を弾いている");

        let nt_head: Vec<u8> = 1u32
            .to_le_bytes()
            .iter()
            .chain(1u32.to_le_bytes().iter())
            .chain(0u32.to_le_bytes().iter())
            .copied()
            .collect();
        let hits = good
            .windows(nt_head.len())
            .filter(|w| *w == nt_head.as_slice())
            .count();
        assert_eq!(hits, 2, "一致の数が想定と違う。位置の採り方を見直すこと");

        let at = good
            .windows(nt_head.len())
            .position(|w| w == nt_head.as_slice())
            .expect("節表の頭が blob に載っている");
        let mut orphan = good.clone();
        orphan[at] = 0;
        match decode_all(&orphan, root) {
            Err(e) => assert!(
                e.contains("no node table"),
                "断った理由が違う（別の検査を踏んでいる）: {e}"
            ),
            Ok(_) => panic!("節表を失った file_id の出現を読んでしまった"),
        }
    }

    #[test]
    fn a_fork_range_outside_the_table_is_not_written() {
        use crate::search::store::node_table::NodeCursor;

        let root = Path::new("/tmp/obs-shogi-fork-write");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });

        let mut nt = NodeTable::empty();
        nt.nodes.push(NodeCursor {
            tesuu: 0,
            fork_off: 0,
            fork_len: 3,
        });
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();
        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-fork-write/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );

        let key = PositionKey {
            z0: 0x8800_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[key.bucket() as usize].push((
            key,
            Occurrence {
                file_id: 1,
                r#gen: 1,
                node_id: 0,
            },
        ));

        let mut blob = Vec::new();
        let err = encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect_err("表の外を指す範囲を書いてしまった");
        assert!(
            err.contains("is out of the fork table for file"),
            "断った理由が違う: {err}"
        );
    }

    #[test]
    fn a_node_id_outside_the_table_is_not_written() {
        let root = Path::new("/tmp/obs-shogi-node-write");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });
        let mut nt = NodeTable::empty();
        nt.nodes.push(crate::search::store::node_table::NodeCursor {
            tesuu: 0,
            fork_off: 0,
            fork_len: 0,
        });
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();
        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-node-write/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );

        let key = PositionKey {
            z0: 0x7700_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[key.bucket() as usize].push((
            key,
            Occurrence {
                file_id: 1,
                r#gen: 1,
                node_id: 5,
            },
        ));

        let mut blob = Vec::new();
        let err = encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect_err("範囲外の node_id を書いてしまった");
        assert!(
            err.contains("is out of range for file"),
            "断った理由が違う: {err}"
        );
    }

    #[test]
    fn an_unsorted_bucket_is_not_written() {
        let root = Path::new("/tmp/obs-shogi-unsorted-write");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });
        let mut nt = NodeTable::empty();
        nt.nodes.push(crate::search::store::node_table::NodeCursor {
            tesuu: 0,
            fork_off: 0,
            fork_len: 0,
        });
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();
        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-unsorted-write/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );
        let occ = Occurrence {
            file_id: 1,
            r#gen: 1,
            node_id: 0,
        };

        let hi = PositionKey {
            z0: 0x6600_0000_0000_0009,
            z1: 0,
        };
        let lo = PositionKey {
            z0: 0x6600_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[hi.bucket() as usize].push((hi, occ));
        buckets[hi.bucket() as usize].push((lo, occ));

        let mut blob = Vec::new();
        let err = encode_all(
            &mut blob,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect_err("並びが崩れた桶を書いてしまった");
        assert!(err.contains("is not sorted"), "断った理由が違う: {err}");
    }

    #[test]
    fn a_fork_range_outside_the_table_is_refused() {
        use crate::search::store::node_table::{ForkPtr, NodeCursor};

        let root = Path::new("/tmp/obs-shogi-fork-guard");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });

        let mut nt = NodeTable::empty();
        nt.nodes.push(NodeCursor {
            tesuu: 3,
            fork_off: 0,
            fork_len: 2,
        });
        nt.forks.push(ForkPtr {
            te: 1,
            fork_index: 0,
        });
        nt.forks.push(ForkPtr {
            te: 2,
            fork_index: 1,
        });
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();
        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-fork-guard/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );

        let key = PositionKey {
            z0: 0x4400_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[key.bucket() as usize].push((
            key,
            Occurrence {
                file_id: 1,
                r#gen: 1,
                node_id: 0,
            },
        ));

        let mut good = Vec::new();
        encode_all(
            &mut good,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect("書けない");
        assert!(
            decode_all(&good, root).is_ok(),
            "正しい fork の範囲を弾いている"
        );

        let node_rec: Vec<u8> = 3u32
            .to_le_bytes()
            .iter()
            .chain(0u32.to_le_bytes().iter())
            .chain(2u16.to_le_bytes().iter())
            .chain(0u16.to_le_bytes().iter())
            .copied()
            .collect();
        let hits = good
            .windows(node_rec.len())
            .filter(|w| *w == node_rec.as_slice())
            .count();
        assert_eq!(hits, 1, "節の欄と同じ並びが blob に {hits} 箇所ある");
        let at = good
            .windows(node_rec.len())
            .position(|w| w == node_rec.as_slice())
            .expect("節の欄が blob に載っている");
        let mut broken = good.clone();
        broken[at + 8] = 9;
        match decode_all(&broken, root) {
            Ok(_) => panic!("分岐の表の外を指す範囲を読んでしまった"),
            Err(e) => assert!(
                e.contains("out of the fork table"),
                "別の検査で落ちている: {e}"
            ),
        }
    }

    #[test]
    fn a_node_id_outside_the_table_is_refused() {
        use crate::search::store::node_table::NodeCursor;

        let root = Path::new("/tmp/obs-shogi-node-guard");
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 7,
        });

        let mut nt = NodeTable::empty();
        for tesuu in 0..2u32 {
            nt.nodes.push(NodeCursor {
                tesuu,
                fork_off: 0,
                fork_len: 0,
            });
        }
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(nt));

        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();
        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: PathBuf::from("/tmp/obs-shogi-node-guard/a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );

        let key = PositionKey {
            z0: 0x3300_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[key.bucket() as usize].push((
            key,
            Occurrence {
                file_id: 1,
                r#gen: 7,
                node_id: 1,
            },
        ));

        let mut good = Vec::new();
        encode_all(
            &mut good,
            &EncodeCtx {
                root_dir: root,
                scan: &scan,
                path_to_id: &path_to_id,
                next_file_id: 2,
                ft: &ft,
                nts: &nts,
            },
            &buckets,
        )
        .expect("書けない");
        assert!(
            decode_all(&good, root).is_ok(),
            "正しい node_id を弾いている"
        );

        let occ_rec: Vec<u8> = 1u32
            .to_le_bytes()
            .iter()
            .chain(7u32.to_le_bytes().iter())
            .chain(1u32.to_le_bytes().iter())
            .copied()
            .collect();
        let hits = good
            .windows(occ_rec.len())
            .filter(|w| *w == occ_rec.as_slice())
            .count();
        assert_eq!(hits, 1, "出現と同じ並びが blob に {hits} 箇所ある");
        let at = good
            .windows(occ_rec.len())
            .position(|w| w == occ_rec.as_slice())
            .expect("出現が blob に載っている");
        let mut broken = good.clone();
        broken[at + 8] = 9;
        match decode_all(&broken, root) {
            Ok(_) => panic!("節表の外を指す node_id を読んでしまった"),
            Err(e) => assert!(e.contains("is out of range"), "別の検査で落ちている: {e}"),
        }
    }

    #[test]
    fn a_node_table_that_is_not_after_the_previous_one_is_refused() {
        use crate::search::store::node_table::NodeTableBuilder;
        use crate::search::types::ForkPointer;

        let root = Path::new("/tmp/obs-shogi-nt-dup");
        let mut ft = FileTable::default();
        for (id, path) in [(1u32, "a.kif"), (2u32, "b.kif"), (3u32, "c.kif")] {
            ft.upsert(FileEntry {
                file_id: id,
                path: path.to_owned(),
                deleted: false,
                indexed: true,
                r#gen: 1,
            });
        }

        let mut nts = NodeTables::default();
        for (id, nodes) in [(1u32, 2usize), (2u32, 3usize), (3u32, 4usize)] {
            let mut b = NodeTableBuilder::new();
            for n in 0..nodes {
                b.push_node(
                    n as u32,
                    &[ForkPointer {
                        te: n as u32,
                        fork_index: 0,
                    }],
                );
            }
            nts.upsert(id, Arc::new(b.finish()));
        }

        let path_to_id: HashMap<String, FileId> = [
            ("a.kif".to_owned(), 1u32),
            ("b.kif".to_owned(), 2u32),
            ("c.kif".to_owned(), 3u32),
        ]
        .into_iter()
        .collect();
        let scan = snapshot_from_records(
            root,
            vec![
                FileRecord {
                    path: PathBuf::from("/tmp/obs-shogi-nt-dup/a.kif"),
                    kind: KifuKind::Kif,
                    size: 10,
                    mtime_ms: 1,
                },
                FileRecord {
                    path: PathBuf::from("/tmp/obs-shogi-nt-dup/b.kif"),
                    kind: KifuKind::Kif,
                    size: 10,
                    mtime_ms: 1,
                },
                FileRecord {
                    path: PathBuf::from("/tmp/obs-shogi-nt-dup/c.kif"),
                    kind: KifuKind::Kif,
                    size: 10,
                    mtime_ms: 1,
                },
            ],
        );

        let key = PositionKey {
            z0: 0x7700_0000_0000_0001,
            z1: 0,
        };
        let mut buckets: BucketEntries = empty_buckets();
        buckets[key.bucket() as usize].push((
            key,
            Occurrence {
                file_id: 1,
                r#gen: 1,
                node_id: 1,
            },
        ));

        let ctx = EncodeCtx {
            root_dir: root,
            scan: &scan,
            path_to_id: &path_to_id,
            next_file_id: 4,
            ft: &ft,
            nts: &nts,
        };
        let mut good = Vec::new();
        encode_all(&mut good, &ctx, &buckets).expect("書けない");
        assert!(decode_all(&good, root).is_ok(), "正しい blob を弾いている");

        let head: Vec<u8> = 3u32
            .to_le_bytes()
            .iter()
            .chain(4u32.to_le_bytes().iter())
            .chain(4u32.to_le_bytes().iter())
            .copied()
            .collect();
        let hits = good
            .windows(head.len())
            .filter(|w| *w == head.as_slice())
            .count();
        assert_eq!(hits, 1, "節表の頭と同じ並びが blob に {hits} 箇所ある");
        let at = good
            .windows(head.len())
            .position(|w| w == head.as_slice())
            .expect("節表の頭が blob に載っている");

        for (to, what) in [
            (1u8, "前の節表を上書きする file_id"),
            (2u8, "直前と同じ file_id"),
        ] {
            let mut broken = good.clone();
            broken[at] = to;
            match decode_all(&broken, root) {
                Ok(_) => panic!("{what}を読んでしまった"),
                Err(e) => assert!(e.contains("is not after"), "別の検査で落ちている: {e}"),
            }
        }
    }
    fn a_small_index(
        root: &Path,
    ) -> (IndexSnapshot, ScanSnapshot, HashMap<String, FileId>, FileId) {
        use crate::search::store::bucket::bucketize_entries;
        use crate::search::store::node_table::NodeTableBuilder;
        use crate::search::store::snapshot::IndexState;

        let entry = FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        };
        let mut ft = FileTable::default();
        ft.upsert(entry.clone());

        let mut b = NodeTableBuilder::new();
        b.push_node(0, &[]);
        let mut nts = NodeTables::default();
        nts.upsert(1, Arc::new(b.finish()));

        let key = PositionKey {
            z0: 0x1100_0000_0000_0001,
            z1: 0x2222,
        };
        let by_bucket = bucketize_entries(vec![(
            key,
            Occurrence {
                file_id: 1,
                r#gen: 1,
                node_id: 0,
            },
        )]);

        let snap = IndexSnapshot::default()
            .with_state(IndexState::Ready)
            .with_files(vec![(entry, nts.get(1).expect("節表").clone(), by_bucket)]);

        let scan = snapshot_from_records(
            root,
            vec![FileRecord {
                path: root.join("a.kif"),
                kind: KifuKind::Kif,
                size: 10,
                mtime_ms: 1,
            }],
        );
        let path_to_id: HashMap<String, FileId> =
            [("a.kif".to_owned(), 1u32)].into_iter().collect();

        (snap, scan, path_to_id, 2)
    }

    #[test]
    fn a_checkpoint_can_be_written_and_read_back() {
        use crate::storage::InMemory;

        let root = Path::new("/tmp/obs-shogi-roundtrip");
        let (snap, scan, path_to_id, next) = a_small_index(root);
        let store = InMemory::new();

        save_checkpoint(&store, root, &snap, &scan, &path_to_id, next).expect("置けない");
        let back = try_restore(&store, root).expect("読み戻せない");

        let key = PositionKey {
            z0: 0x1100_0000_0000_0001,
            z1: 0x2222,
        };
        let restored = crate::search::store::index_store::IndexStore::default();
        restored.install_restored(
            back.index.file_table,
            back.index.node_tables,
            back.index.buckets,
        );
        let hits = restored.snapshot().search_occurrences_by_key(key);
        assert_eq!(hits.len(), 1, "読み戻した索引でヒットしない");
        assert_eq!(hits[0].file_id, 1);
        assert_eq!(hits[0].node_id, 0);

        assert_eq!(back.scan.next_file_id, next);
        assert_eq!(
            back.scan.path_to_id.get("a.kif"),
            Some(&1u32),
            "path_to_id が戻っていない"
        );
        assert_eq!(
            back.scan.snapshot.by_path.len(),
            1,
            "走査の記録が戻っていない"
        );
    }

    #[test]
    fn restoring_without_a_checkpoint_fails() {
        use crate::storage::InMemory;

        let store = InMemory::new();
        assert!(try_restore(&store, Path::new("/tmp/obs-shogi-none")).is_err());
    }

    #[test]
    fn a_failing_store_makes_the_checkpoint_fail() {
        use crate::storage::InMemory;

        let root = Path::new("/tmp/obs-shogi-failing");
        let (snap, scan, path_to_id, next) = a_small_index(root);

        let err = save_checkpoint(&InMemory::failing(), root, &snap, &scan, &path_to_id, next)
            .expect_err("落ちるはずが通った");
        assert!(err.contains("仕込んだ失敗"), "別の理由で落ちている: {err}");
    }

    #[test]
    fn a_checkpoint_of_another_project_is_refused_even_under_the_same_key() {
        use crate::storage::{BlobStore, InMemory};

        let mine = Path::new("/tmp/obs-shogi-mine");
        let theirs = Path::new("/tmp/obs-shogi-theirs");
        let (snap, scan, path_to_id, next) = a_small_index(mine);
        let store = InMemory::new();

        save_checkpoint(&store, mine, &snap, &scan, &path_to_id, next).expect("置けない");

        let blob = store.load(&cache_key(mine)).expect("置いたものが無い");
        store.save(&cache_key(theirs), &blob).expect("置けない");

        let err = match try_restore(&store, theirs) {
            Ok(_) => panic!("別のプロジェクトのものを読んでいる"),
            Err(e) => e,
        };
        assert!(
            err.contains("root hash mismatch"),
            "別の理由で落ちている: {err}"
        );
    }
}
