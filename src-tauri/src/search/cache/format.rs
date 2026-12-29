//! 索引と棋譜の一覧を変換した、キャッシュのバイト列の形式。項目の順序、バージョン、内容の検査を隠蔽する。
//!
//! 形式の約束は次のとおりである。
//!
//! - `CACHE_VERSION` は、バイト列の形式、棋譜から局面を取得する規則、棋譜のパスの表記の組を表す。
//!   復元した索引は、大きさと更新時刻が変わらない棋譜を読み取り直さないで使用する。
//!   バージョンが一致しないキャッシュは、復元を拒否する
//! - `FileId` は、ファイルの表の件数以下である。大きい `FileId` があるキャッシュは、復元を拒否する

use std::path::Path;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::kifu::format::KifuFormat;
use crate::search::cache::bytes::{Reader, Writer};
use crate::search::catalog::Catalog;
use crate::search::position::position_key::PositionKey;
use crate::search::scan::KifuFile;
use crate::search::store::contents::{IndexContents, BUCKET_COUNT};
use crate::search::store::file_table::{FileEntry, FileTable};
use crate::search::store::positions::{NodeSpan, NodeTable};
use crate::search::store::segment::Segment;
use crate::search::types::{FileId, ForkPointer, Occurrence};
use crate::storage::Codec;

const MAGIC: [u8; 8] = *b"OBSIXv01";

const CACHE_VERSION: u32 = 7;

/// 1つの要素が使用する最小のバイト数。`Reader::len` に渡す。
mod min_bytes {
    pub(super) const FILE_ENTRY: usize = 4 + 4 + 1 + 1 + 4;
    pub(super) const KIFU_FILE: usize = 4 + 1 + 8 + 8;
    pub(super) const PATH_TO_ID: usize = 4 + 4;
    pub(super) const NODE_TABLE: usize = 4 + 4 + 4;
    pub(super) const NODE: usize = 4 + 4 + 2 + 2;
    pub(super) const FORK: usize = 4 + 4;
    pub(super) const OCCURRENCE: usize = 8 + 8 + 4 + 4 + 4;
}

/// `root` のワークスペースの、索引と棋譜の一覧を変換する `Codec`。
pub(super) struct IndexCodec<'a> {
    pub(super) root: &'a Path,
}

impl Codec for IndexCodec<'_> {
    type Input<'a> = (&'a IndexContents, &'a Catalog);
    type Output = (IndexContents, Catalog);

    fn encode(&self, (contents, catalog): Self::Input<'_>) -> Result<Vec<u8>, String> {
        let mut w = Writer::default();
        write_header(&mut w, self.root);
        write_file_entries(&mut w, contents.files());
        write_catalog(&mut w, catalog);
        write_node_tables(&mut w, contents.files());
        for bucket in 0..BUCKET_COUNT {
            write_segment(&mut w, &contents.live_segment(bucket));
        }
        Ok(w.finish())
    }

    fn decode(&self, bytes: Vec<u8>) -> Result<Self::Output, String> {
        let mut r = Reader::new(&bytes);
        read_header(&mut r, self.root)?;
        let (mut files, max_id) = read_file_entries(&mut r)?;
        let catalog = read_catalog(&mut r, max_id)?;
        read_node_tables(&mut r, &mut files, max_id)?;
        let segments = read_segments(&mut r, &files)?;
        Ok((IndexContents::restored(files, segments), catalog))
    }
}

/// ワークスペースのパスのハッシュを返す。キャッシュの内容が、同じワークスペースのものかどうかの照合に使用する。
pub(super) fn root_hash(root: &Path) -> blake3::Hash {
    blake3::hash(root.to_string_lossy().as_bytes())
}

fn write_header(w: &mut Writer, root: &Path) {
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as u64);
    w.bytes(&MAGIC);
    w.u32(CACHE_VERSION);
    w.u64(now_ms);
    w.bytes(root_hash(root).as_bytes());
}

fn read_header(r: &mut Reader<'_>, root: &Path) -> Result<(), String> {
    if r.array()? != MAGIC {
        return Err("bad magic".to_owned());
    }
    let version = r.u32()?;
    if version != CACHE_VERSION {
        return Err(format!("bad version: {version}"));
    }
    let _written_ms = r.u64()?;
    if r.array()? != *root_hash(root).as_bytes() {
        return Err("root hash mismatch (different project root)".to_owned());
    }
    Ok(())
}

fn write_file_entries(w: &mut Writer, files: &FileTable) {
    w.len(files.iter().count());
    for (file_id, entry) in files.iter() {
        w.u32(file_id);
        w.u32(entry.generation);
        w.u8(entry.deleted.into());
        w.u8(entry.indexed.into());
        w.string(&entry.path);
    }
}

/// `NodeTable` が空のファイルの表と、`FileId` の最大の値を返す。
fn read_file_entries(r: &mut Reader<'_>) -> Result<(FileTable, FileId), String> {
    let len = r.len(min_bytes::FILE_ENTRY)?;
    let max_id = len as FileId;
    let mut files = FileTable::default();
    for _ in 0..len {
        let file_id = read_file_id(r, max_id)?;
        let entry = FileEntry {
            generation: r.u32()?,
            deleted: r.u8()? != 0,
            indexed: r.u8()? != 0,
            path: r.str()?.into(),
            nodes: Arc::default(),
        };
        files.insert(file_id, entry);
    }
    Ok((files, max_id))
}

fn read_file_id(r: &mut Reader<'_>, max_id: FileId) -> Result<FileId, String> {
    let file_id = r.u32()?;
    if file_id > max_id {
        return Err(format!("bad file_id: {file_id} (file_table len {max_id})"));
    }
    Ok(file_id)
}

fn write_catalog(w: &mut Writer, catalog: &Catalog) {
    let files = catalog.by_path();
    w.len(files.len());
    for (_, cataloged) in &files {
        let file = &cataloged.file;
        w.string(&file.path.to_string_lossy());
        w.u8(format_code(file.format));
        w.u64(file.size);
        w.u64(file.mtime_ms);
    }
    w.u32(catalog.next_id());
    w.len(files.len());
    for (key, cataloged) in files {
        w.string(key);
        w.u32(cataloged.file_id);
    }
}

fn read_catalog(r: &mut Reader<'_>, max_id: FileId) -> Result<Catalog, String> {
    let files = (0..r.len(min_bytes::KIFU_FILE)?)
        .map(|_| {
            Ok(KifuFile {
                path: r.str()?.into(),
                format: format_of_code(r.u8()?)?,
                size: r.u64()?,
                mtime_ms: r.u64()?,
            })
        })
        .collect::<Result<_, String>>()?;
    let next_id = r.u32()?;
    let ids = (0..r.len(min_bytes::PATH_TO_ID)?)
        .map(|_| Ok((r.str()?.to_owned(), read_file_id(r, max_id)?)))
        .collect::<Result<_, String>>()?;
    Catalog::restored(files, ids, next_id)
}

fn format_code(format: KifuFormat) -> u8 {
    match format {
        KifuFormat::Kif => 1,
        KifuFormat::Ki2 => 2,
        KifuFormat::Csa => 3,
        KifuFormat::Jkf => 4,
    }
}

fn format_of_code(code: u8) -> Result<KifuFormat, String> {
    match code {
        1 => Ok(KifuFormat::Kif),
        2 => Ok(KifuFormat::Ki2),
        3 => Ok(KifuFormat::Csa),
        4 => Ok(KifuFormat::Jkf),
        _ => Err(format!("bad kind: {code}")),
    }
}

fn write_node_tables(w: &mut Writer, files: &FileTable) {
    w.len(files.iter().count());
    for (file_id, entry) in files.iter() {
        let (spans, forks) = (entry.nodes.spans(), entry.nodes.forks());
        w.u32(file_id);
        w.len(spans.len());
        w.len(forks.len());
        for span in spans {
            w.u32(span.tesuu);
            w.u32(span.fork_start);
            w.u16(span.fork_len);
            w.u16(0);
        }
        for fork in forks {
            w.u32(fork.te);
            w.u32(fork.fork_index);
        }
    }
}

fn read_node_tables(
    r: &mut Reader<'_>,
    files: &mut FileTable,
    max_id: FileId,
) -> Result<(), String> {
    let mut previous: Option<FileId> = None;
    for _ in 0..r.len(min_bytes::NODE_TABLE)? {
        let file_id = read_file_id(r, max_id)?;
        if let Some(previous) = previous.filter(|previous| file_id <= *previous) {
            return Err(format!(
                "node table file_id {file_id} is not after {previous}"
            ));
        }
        previous = Some(file_id);

        let nodes =
            Arc::new(read_node_table(r).map_err(|e| format!("node table of file {file_id}: {e}"))?);
        let entry = files
            .get(file_id)
            .ok_or_else(|| format!("file {file_id} has a node table but no file entry"))?;
        let entry = FileEntry {
            nodes,
            ..entry.clone()
        };
        files.insert(file_id, entry);
    }
    Ok(())
}

fn read_node_table(r: &mut Reader<'_>) -> Result<NodeTable, String> {
    let spans_len = r.len(min_bytes::NODE)?;
    let forks_len = r.len(min_bytes::FORK)?;
    let mut spans = Vec::with_capacity(spans_len);
    for _ in 0..spans_len {
        spans.push(NodeSpan {
            tesuu: r.u32()?,
            fork_start: r.u32()?,
            fork_len: r.u16()?,
        });
        let _padding = r.u16()?;
    }
    let mut forks = Vec::with_capacity(forks_len);
    for _ in 0..forks_len {
        forks.push(ForkPointer {
            te: r.u32()?,
            fork_index: r.u32()?,
        });
    }
    NodeTable::from_parts(spans, forks)
}

fn write_segment(w: &mut Writer, segment: &Segment) {
    w.len(segment.len());
    for (key, occ) in segment.iter() {
        w.u64(key.z0);
        w.u64(key.z1);
        w.u32(occ.file_id);
        w.u32(occ.r#gen);
        w.u32(occ.node_id);
    }
}

fn read_segments(r: &mut Reader<'_>, files: &FileTable) -> Result<[Segment; BUCKET_COUNT], String> {
    let mut segments = std::array::from_fn(|_| Segment::default());
    for (bucket, segment) in segments.iter_mut().enumerate() {
        *segment = read_segment(r, files, bucket)?;
    }
    Ok(segments)
}

fn read_segment(r: &mut Reader<'_>, files: &FileTable, bucket: usize) -> Result<Segment, String> {
    let len = r.len(min_bytes::OCCURRENCE)?;
    let mut segment = Segment::with_capacity(len);
    let mut previous: Option<PositionKey> = None;
    for _ in 0..len {
        let key = PositionKey {
            z0: r.u64()?,
            z1: r.u64()?,
        };
        let occ = Occurrence {
            file_id: r.u32()?,
            r#gen: r.u32()?,
            node_id: r.u32()?,
        };
        if key.bucket() as usize != bucket {
            return Err(format!(
                "key belongs to bucket {} but was stored in {bucket}",
                key.bucket()
            ));
        }
        if previous.is_some_and(|previous| key < previous) {
            return Err(format!("bucket {bucket} is not sorted"));
        }
        previous = Some(key);
        refuse_dangling(&occ, files)?;
        segment.push(key, occ);
    }
    Ok(segment)
}

fn refuse_dangling(occ: &Occurrence, files: &FileTable) -> Result<(), String> {
    let Occurrence {
        file_id, node_id, ..
    } = *occ;
    let nodes = files.get(file_id).map_or(0, |entry| entry.nodes.len());
    if nodes == 0 {
        return Err(format!("file {file_id} has occurrences but no node table"));
    }
    if node_id as usize >= nodes {
        return Err(format!(
            "node_id {node_id} is out of range for file {file_id} (nodes {nodes})"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::fixtures::{file_with, key_of};
    use std::path::PathBuf;

    fn codec() -> IndexCodec<'static> {
        IndexCodec {
            root: Path::new("/tmp/project-a"),
        }
    }

    fn decode_error(bytes: Vec<u8>) -> String {
        codec()
            .decode(bytes)
            .map(|_| ())
            .expect_err("壊れたキャッシュを読んでしまった")
    }

    fn versioned(version: u32) -> Vec<u8> {
        let mut w = Writer::default();
        w.bytes(&MAGIC);
        w.u32(version);
        w.finish()
    }

    fn kifu(name: &str, format: KifuFormat, size: u64) -> KifuFile {
        KifuFile {
            path: codec().root.join(name),
            format,
            size,
            mtime_ms: 1_700_000_000_000 + size,
        }
    }

    /// `names` の棋譜が、`keys` の局面を順に1つずつ持つ索引と、その棋譜の一覧。
    fn index_of(names: &[&str], keys: &[u64]) -> (IndexContents, Catalog) {
        let files = names
            .iter()
            .zip(0..)
            .map(|(name, size)| kifu(name, KifuFormat::Kif, size))
            .collect::<Vec<_>>();
        let (catalog, cataloged) = Catalog::first(&files);
        let keys: Vec<PositionKey> = keys.iter().map(|z0| key_of(*z0)).collect();
        let mut contents = IndexContents::default();
        contents.add(
            cataloged
                .iter()
                .map(|f| file_with(f.file_id, &keys))
                .collect(),
        );
        (contents, catalog)
    }

    fn encode((contents, catalog): &(IndexContents, Catalog)) -> Vec<u8> {
        codec().encode((contents, catalog)).expect("書けない")
    }

    type Row = (u64, u64, FileId, u32, u32);

    fn rows(contents: &IndexContents) -> Vec<Row> {
        (0..BUCKET_COUNT)
            .flat_map(|bucket| {
                let segment = contents.live_segment(bucket);
                let rows = segment
                    .iter()
                    .map(|(k, o)| (k.z0, k.z1, o.file_id, o.r#gen, o.node_id));
                rows.collect::<Vec<_>>()
            })
            .collect()
    }

    #[test]
    fn superseded_and_newer_versions_are_refused() {
        const _: () = assert!(CACHE_VERSION == 7, "過去に使用した番号に戻さない");
        for version in (0..CACHE_VERSION).chain([CACHE_VERSION + 1]) {
            let error = decode_error(versioned(version));
            assert!(
                error.contains("bad version"),
                "版 {version}: 理由が版でない: {error}"
            );
        }
        assert!(!decode_error(versioned(CACHE_VERSION)).contains("bad version"));

        let mut newer = encode(&index_of(&["a.kif"], &[1]));
        assert!(codec().decode(newer.clone()).is_ok());
        newer[MAGIC.len()] += 1;
        assert!(decode_error(newer).contains("bad version"));
    }

    #[test]
    fn a_file_that_is_not_an_index_cannot_be_read() {
        assert!(decode_error(b"PK\x03\x04....\x07\0\0\0".to_vec()).contains("bad magic"));
    }

    #[test]
    fn an_index_built_for_another_project_cannot_be_read() {
        let (contents, catalog) = index_of(&["a.kif"], &[1]);
        let other = IndexCodec {
            root: Path::new("/tmp/project-b"),
        };
        let bytes = other.encode((&contents, &catalog)).expect("書けない");
        assert!(decode_error(bytes).contains("root hash"));
    }

    /// 見出しの後に、`lens` の数を順に書き込んだキャッシュ。
    fn header_and(lens: &[u32]) -> Writer {
        let mut w = Writer::default();
        write_header(&mut w, codec().root);
        for len in lens {
            w.u32(*len);
        }
        w
    }

    fn write_one_file_entry(w: &mut Writer, file_id: FileId) {
        w.u32(1);
        w.u32(file_id);
        w.u32(1);
        w.u8(0);
        w.u8(1);
        w.string("");
    }

    #[test]
    fn a_file_id_from_a_corrupt_cache_cannot_decide_how_much_to_allocate() {
        let mut w = header_and(&[]);
        write_one_file_entry(&mut w, u32::MAX);
        assert!(decode_error(w.finish()).contains("bad file_id"));
    }

    #[test]
    fn a_corrupt_length_cannot_decide_how_much_to_allocate() {
        let next_id = 1;
        let node_table_of_0 = [0, 0, next_id, 0, 1, 0];
        for (label, before) in [
            ("file_table", &[][..]),
            ("scan_records", &[0]),
            ("path_to_id", &[0, 0, next_id]),
            ("node_tables", &[0, 0, next_id, 0]),
            ("buckets", &[0, 0, next_id, 0, 0]),
            ("nodes_len", &node_table_of_0),
            ("forks_len", &[0, 0, next_id, 0, 1, 0, 0]),
        ] {
            let mut w = header_and(before);
            w.u32(u32::MAX);
            w.u32(0);
            let error = decode_error(w.finish());
            assert!(
                error.contains("bad length"),
                "{label}: 理由が長さでない: {error}"
            );
        }
    }

    #[test]
    fn no_min_bytes_estimate_is_larger_than_what_is_written() {
        let written = |write: &dyn Fn(&mut Writer)| {
            let mut w = Writer::default();
            write(&mut w);
            w.finish().len()
        };
        let len_field = 4;

        let mut files = FileTable::default();
        files.insert(
            0,
            FileEntry {
                path: "".into(),
                generation: 0,
                deleted: false,
                indexed: false,
                nodes: Arc::default(),
            },
        );
        assert_eq!(
            written(&|w| write_file_entries(w, &files)),
            len_field + min_bytes::FILE_ENTRY
        );
        assert_eq!(
            written(&|w| write_node_tables(w, &files)),
            len_field + min_bytes::NODE_TABLE
        );

        let (catalog, _) = Catalog::first(&[KifuFile {
            path: PathBuf::new(),
            format: KifuFormat::Kif,
            size: 0,
            mtime_ms: 0,
        }]);
        let next_id = 4;
        assert_eq!(
            written(&|w| write_catalog(w, &catalog)),
            len_field + min_bytes::KIFU_FILE + next_id + len_field + min_bytes::PATH_TO_ID
        );

        let mut nodes = NodeTable::default();
        nodes.push(
            1,
            &[ForkPointer {
                te: 1,
                fork_index: 0,
            }],
        );
        let entry = files.get(0).expect("項目").clone();
        files.insert(
            0,
            FileEntry {
                nodes: Arc::new(nodes),
                ..entry
            },
        );
        assert_eq!(
            written(&|w| write_node_tables(w, &files)),
            len_field + min_bytes::NODE_TABLE + min_bytes::NODE + min_bytes::FORK
        );

        let (contents, _) = index_of(&["a.kif"], &[1]);
        assert_eq!(
            written(&|w| write_segment(w, &contents.live_segment(0))),
            len_field + min_bytes::OCCURRENCE
        );
    }

    #[test]
    fn a_cache_cut_anywhere_is_refused_without_a_panic() {
        let bytes = encode(&index_of(&["a.kif", "変化.ki2"], &[1, 2, u64::MAX]));
        for len in 0..bytes.len() {
            decode_error(bytes[..len].to_vec());
        }
    }

    #[test]
    fn an_index_of_a_realistic_size_can_be_read_back() {
        let names: Vec<String> = (0..300).map(|i| format!("{i:03}.kif")).collect();
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        let keys: Vec<u64> = (0..40u64)
            .map(|i| i.wrapping_mul(0x9E37_79B9_7F4A_7C15))
            .collect();
        let index = index_of(&names, &keys);

        let (contents, catalog) = codec().decode(encode(&index)).expect("読み戻せない");

        assert_eq!(contents.files().counts().live, 300);
        assert_eq!(catalog.len(), 300);
        assert_eq!(rows(&contents).len(), 300 * 40);
        assert_eq!(rows(&contents), rows(&index.0));
    }

    #[test]
    fn what_is_written_to_the_cache_is_what_is_read_back() {
        use crate::search::store::contents::IndexedFile;
        use crate::search::store::positions::FilePositions;

        let formats = [
            ("a.kif", KifuFormat::Kif),
            ("b.csa", KifuFormat::Csa),
            ("c.jkf", KifuFormat::Jkf),
            ("変化.ki2", KifuFormat::Ki2),
        ];
        let files = formats
            .into_iter()
            .zip(77..)
            .map(|((name, format), size)| kifu(name, format, size))
            .collect::<Vec<_>>();
        let (mut catalog, cataloged) = Catalog::first(&files);

        let mut positions = FilePositions::default();
        let forks = [(3, 0), (5, 1)].map(|(te, fork_index)| ForkPointer { te, fork_index });
        positions.push(7, &forks, key_of(0x1100_0000_0000_0000));
        positions.push(9, &[], key_of(0x2200_0000_0000_0000));
        let mut contents = IndexContents::default();
        let indexed_files = |ids: std::ops::RangeInclusive<FileId>| -> Vec<IndexedFile> {
            cataloged
                .iter()
                .filter(|f| ids.contains(&f.file_id))
                .map(|f| IndexedFile {
                    file_id: f.file_id,
                    path: f.file.path.to_string_lossy().into(),
                    indexed: f.file_id != 3,
                    positions: positions.clone(),
                })
                .collect()
        };
        contents.add(indexed_files(1..=4));
        contents.add(indexed_files(3..=4));
        contents.delete(&[2]);
        let remaining = catalog
            .by_path()
            .iter()
            .map(|(_, f)| f.file.clone())
            .filter(|file| file.format != KifuFormat::Csa)
            .collect();
        catalog.rescanned(&crate::search::scan::Scan {
            files: remaining,
            unreadable: Vec::new(),
            unknown_gaps: false,
        });

        let written = (contents, catalog);
        let (contents, catalog) = codec().decode(encode(&written)).expect("読み戻せない");

        assert_eq!(catalog.next_id(), 5);
        assert_eq!(catalog.by_path(), written.1.by_path());
        assert_eq!(rows(&contents), rows(&written.0));
        assert_eq!(rows(&contents).len(), 6);
        for (before, after) in written.0.files().iter().zip(contents.files().iter()) {
            let of = |(file_id, e): (FileId, &FileEntry)| {
                let cursors: Vec<_> = (0..3).map(|node| e.nodes.cursor(node)).collect();
                let path = e.path.to_string();
                (file_id, path, e.generation, e.deleted, e.indexed, cursors)
            };
            assert_eq!(of(after), of(before));
        }
        assert_eq!(contents.files().iter().count(), 4);
    }

    fn replaced(bytes: &[u8], from: &[u8], at: usize, to: u8) -> Vec<u8> {
        let mut found = (0..bytes.len()).filter(|i| bytes[*i..].starts_with(from));
        let start = found.next().expect("置き換える並びが無い");
        assert_eq!(found.next(), None, "置き換える並びが2箇所以上ある");
        let mut bytes = bytes.to_vec();
        bytes[start + at] = to;
        bytes
    }

    #[test]
    fn a_bucket_that_is_out_of_order_or_in_the_wrong_place_is_refused() {
        let high = 0x1100_0000_0000_0009u64;
        let good = encode(&index_of(&["a.kif"], &[0x1100_0000_0000_0001, high]));
        assert!(
            codec().decode(good.clone()).is_ok(),
            "正しいバケットを弾いている"
        );

        let elsewhere = replaced(&good, &high.to_le_bytes(), 7, 0x10);
        assert!(decode_error(elsewhere).contains("key belongs to bucket"));
        let unsorted = replaced(&good, &high.to_le_bytes(), 0, 0);
        assert!(decode_error(unsorted).contains("is not sorted"));
    }

    fn occurrence_row(key: u64, file_id: FileId, node_id: u32) -> Vec<u8> {
        let mut w = Writer::default();
        w.u64(key);
        w.u64(0);
        for v in [file_id, 1, node_id] {
            w.u32(v);
        }
        w.finish()
    }

    #[test]
    fn an_occurrence_that_points_nowhere_is_refused() {
        let key = 0x5500_0000_0000_0001;
        let good = encode(&index_of(&["a.kif"], &[key]));
        let row = occurrence_row(key, 1, 0);

        let no_table = replaced(&good, &row, 16, 0);
        assert!(decode_error(no_table).contains("has occurrences but no node table"));
        let no_node = replaced(&good, &row, 24, 1);
        assert!(decode_error(no_node).contains("is out of range"));
    }

    /// 2つの棋譜が、手数が `TESUU` で変化が1つの局面を1つずつ持つキャッシュ。
    fn with_one_fork_each() -> Vec<u8> {
        let (mut contents, catalog) = index_of(&["a.kif", "b.kif"], &[]);
        for file_id in [1, 2] {
            let mut file = file_with(file_id, &[]);
            let fork = ForkPointer {
                te: 3,
                fork_index: 0,
            };
            file.positions.push(TESUU + file_id, &[fork], key_of(1));
            contents.add(vec![file]);
        }
        encode(&(contents, catalog))
    }

    const TESUU: u32 = 0x00AB_CD00;

    fn node_table_of(file_id: FileId) -> Vec<u8> {
        [file_id, 1, 1, TESUU + file_id]
            .iter()
            .flat_map(|v| v.to_le_bytes())
            .collect()
    }

    #[test]
    fn node_tables_must_come_in_the_order_of_the_file_ids() {
        let broken = replaced(&with_one_fork_each(), &node_table_of(2), 0, 1);
        assert!(decode_error(broken).contains("is not after"));
    }

    #[test]
    fn a_fork_range_outside_the_table_is_refused() {
        let fork_len_at = 4 * 5;
        let broken = replaced(&with_one_fork_each(), &node_table_of(1), fork_len_at, 2);
        assert!(decode_error(broken).contains("out of the fork table"));
    }
}
