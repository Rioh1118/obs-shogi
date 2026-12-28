//! 局面のキーを、バケットに振り分ける方法を隠蔽する。

use crate::search::position::position_key::PositionKey;
use crate::search::store::node_table::NodeTableArc;
use crate::search::types::{FileEntry, Occurrence};

/// バケットの数。`PositionKey::bucket` の戻り値の種類の数と等しい。
///
/// キャッシュはバケットの順に出現を保存する。値を変更すると、保存済みのキャッシュを読み取れない。
pub const BUCKET_COUNT: usize = u8::MAX as usize + 1;

/// バケットごとの、局面のキーと出現の一覧。添字は `PositionKey::bucket` の戻り値である。
pub type BucketEntries = [Vec<(PositionKey, Occurrence)>; BUCKET_COUNT];

/// バケットごとのセグメントの一覧。添字は `PositionKey::bucket` の戻り値である。
pub type BucketSegments = [Vec<crate::search::store::segment::SegmentArc>; BUCKET_COUNT];

/// `IndexSnapshot::with_files` に渡す、1つの棋譜の索引。3つの値は同じ `FileId` のものである。
pub type FileBucketEntries = (FileEntry, NodeTableArc, BucketEntries);

pub fn empty_buckets() -> BucketEntries {
    std::array::from_fn(|_| Vec::new())
}

pub fn empty_bucket_segments() -> BucketSegments {
    std::array::from_fn(|_| Vec::new())
}

/// `entries` をバケットに振り分けて、バケットごとに `PositionKey` の昇順に並べる。
///
/// キーが等しい要素の順序は、`entries` の順序と同じである。
pub fn bucketize_entries(entries: Vec<(PositionKey, Occurrence)>) -> BucketEntries {
    let mut buckets = empty_buckets();

    for e in entries {
        buckets[e.0.bucket() as usize].push(e);
    }

    for b in &mut buckets {
        b.sort_by_key(|(k, _)| *k);
    }

    buckets
}
