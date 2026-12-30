//! 索引の内容と、棋譜の追加と削除。
//!
//! 出現をバケットとセグメントに格納する方法と、削除した棋譜の出現を除外する方法を隠蔽する。
//! 入出力とロックを使用しない。共有する値の置き換えは `IndexStore` が実行する。

use std::sync::Arc;

use crate::search::position::position_key::PositionKey;
use crate::search::store::file_table::{FileEntry, FileTable};
use crate::search::store::positions::FilePositions;
use crate::search::store::segment::{order, Segment};
use crate::search::types::{CursorLite, FileId, Occurrence};

/// バケットの数。`PositionKey::bucket` の戻り値の種類の数と等しい。
///
/// キャッシュはバケットの順に出現を保存する。値を変更すると、保存済みのキャッシュを読み取れない。
pub const BUCKET_COUNT: usize = u8::MAX as usize + 1;

/// 1つのバケットの、隣り合うセグメントの件数の比の下限。`fold_tail` が、この比を超えるまで結合する。
const SIZE_RATIO: usize = 2;

/// 索引に追加する、1つの棋譜。
#[derive(Debug, Clone)]
pub struct IndexedFile {
    pub file_id: FileId,
    pub path: Arc<str>,
    /// `FileEntry::indexed` に設定する値
    pub indexed: bool,
    pub positions: FilePositions,
}

/// ある時点の索引の内容。
///
/// 複製のコストは、バケットの数とセグメントの数に比例する。棋譜の内容は複製しない。
#[derive(Debug, Clone)]
pub struct IndexContents {
    files: Arc<FileTable>,
    /// 添字は `PositionKey::bucket` の戻り値である
    buckets: [Vec<Arc<Segment>>; BUCKET_COUNT],
}

impl Default for IndexContents {
    fn default() -> Self {
        Self {
            files: Arc::default(),
            buckets: std::array::from_fn(|_| Vec::new()),
        }
    }
}

impl IndexContents {
    /// 復元した値から内容を作成する。`segments` は、バケットの順の、バケットごとに1つのセグメントである。
    ///
    /// 呼び出し側は、全部の出現が、`files` にある棋譜の局面を指していることを検査する。
    pub fn restored(files: FileTable, segments: [Segment; BUCKET_COUNT]) -> Self {
        Self {
            files: Arc::new(files),
            buckets: segments.map(|segment| {
                if segment.is_empty() {
                    Vec::new()
                } else {
                    vec![Arc::new(segment)]
                }
            }),
        }
    }

    /// 棋譜を追加する。
    ///
    /// 登録済みの `FileId` の場合は、項目を置き換えて、世代を増やす。前の内容の出現は、検索の結果に含まれなくなる。
    ///
    /// 複数の棋譜は、まとめて1回で渡す。1回の呼び出しごとに、ファイルの表の全体を複製する。
    pub fn add(&mut self, added: Vec<IndexedFile>) {
        let files = Arc::make_mut(&mut self.files);
        let mut entries = Vec::with_capacity(added.iter().map(|f| f.positions.len()).sum());
        for file in added {
            let generation = files.next_generation(file.file_id);
            let (nodes, keys) = file.positions.into_parts();
            entries.extend(keys.into_iter().zip(0..).map(|(key, node_id)| {
                let occ = Occurrence {
                    file_id: file.file_id,
                    r#gen: generation,
                    node_id,
                };
                (key, occ)
            }));
            files.insert(
                file.file_id,
                FileEntry {
                    path: file.path,
                    generation,
                    deleted: false,
                    indexed: file.indexed,
                    nodes: Arc::new(nodes),
                },
            );
        }

        entries.sort_unstable_by_key(order);
        for in_bucket in entries.chunk_by(|(a, _), (b, _)| a.bucket() == b.bucket()) {
            let bucket = &mut self.buckets[in_bucket[0].0.bucket() as usize];
            bucket.push(Arc::new(Segment::from_sorted(in_bucket)));
            fold_tail(bucket, files);
        }
    }

    /// 棋譜を削除済みにする。1回の呼び出しごとに、ファイルの表の全体を複製する。
    ///
    /// 出現は索引に残るが、`find` は、削除済みの棋譜の出現を返さない。
    pub fn delete(&mut self, file_ids: &[FileId]) {
        let files = Arc::make_mut(&mut self.files);
        for file_id in file_ids {
            files.mark_deleted(*file_id);
        }
    }

    pub fn files(&self) -> &FileTable {
        &self.files
    }

    /// `key` と一致する出現を、`file_id`、`node_id` の昇順で返す。
    ///
    /// 削除済みの棋譜の出現と、世代が古い出現は含めない。順序は、棋譜を追加した順序に影響されない。
    pub fn find(&self, key: PositionKey) -> Vec<Occurrence> {
        let mut found: Vec<Occurrence> = self.buckets[key.bucket() as usize]
            .iter()
            .flat_map(|segment| segment.find(key))
            .filter(|occ| self.files.is_live(occ))
            .copied()
            .collect();
        found.sort_unstable_by_key(|occ| (occ.file_id, occ.node_id));
        found
    }

    /// 出現の、棋譜の中の位置を返す。索引にない出現の場合は `None` を返す。
    pub fn cursor(&self, occ: &Occurrence) -> Option<CursorLite> {
        self.files.get(occ.file_id)?.nodes.cursor(occ.node_id)
    }

    /// `bucket` の全部の出現を、1つのセグメントに結合して返す。検索の結果に含めない出現は含めない。
    pub fn live_segment(&self, bucket: usize) -> Segment {
        self.buckets[bucket]
            .iter()
            .rev()
            .fold(Segment::default(), |merged, segment| {
                segment.merge_live(&merged, &self.files)
            })
    }
}

/// 末尾の2つのセグメントを、前のセグメントの件数が、後のセグメントの件数の `SIZE_RATIO` 倍を超えるまで結合する。
///
/// 末尾にセグメントを1つ追加するたびに呼び出すと、セグメントの数は、件数の対数に比例する数以下になる。
/// 結合するセグメントにある、削除済みの棋譜の出現と、世代が古い出現は削除する。
fn fold_tail(segments: &mut Vec<Arc<Segment>>, files: &FileTable) {
    while let [.., previous, last] = segments.as_slice() {
        if previous.len() > last.len() * SIZE_RATIO {
            return;
        }
        let merged = previous.merge_live(last, files);
        segments.truncate(segments.len() - 2);
        if !merged.is_empty() {
            segments.push(Arc::new(merged));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::fixtures::{file_with, key_of, live_files, occ_of, one_file};

    fn contents_of(files: Vec<IndexedFile>) -> IndexContents {
        let mut contents = IndexContents::default();
        contents.add(files);
        contents
    }

    fn file_ids(contents: &IndexContents, key: PositionKey) -> Vec<FileId> {
        contents.find(key).iter().map(|occ| occ.file_id).collect()
    }

    fn sizes(bucket: &[Arc<Segment>]) -> Vec<usize> {
        bucket.iter().map(|segment| segment.len()).collect()
    }

    #[test]
    fn adding_keeps_what_is_already_there() {
        let key = key_of(0x1100_0000_0000_0001);
        let mut contents = contents_of(vec![one_file(1, key)]);

        contents.add(vec![one_file(2, key)]);

        assert_eq!(
            file_ids(&contents, key),
            [1, 2],
            "先に入れたファイルが消えている"
        );
        for occ in contents.find(key) {
            assert!(contents.cursor(&occ).is_some(), "局面の位置が残っていない");
        }
    }

    #[test]
    fn a_clone_does_not_see_later_changes() {
        let key = key_of(0x1100_0000_0000_0001);
        let mut contents = contents_of(vec![one_file(1, key)]);
        let before = contents.clone();

        contents.add(vec![one_file(2, key)]);
        contents.delete(&[1]);

        assert_eq!(file_ids(&before, key), [1]);
        assert_eq!(file_ids(&contents, key), [2]);
    }

    #[test]
    fn adding_a_file_again_replaces_its_occurrences() {
        let (old, new) = (key_of(1), key_of(2));
        let mut contents = contents_of(vec![one_file(1, old), one_file(2, old)]);

        contents.add(vec![one_file(1, new)]);
        assert_eq!(file_ids(&contents, old), [2], "前の内容の出現が残った");
        assert_eq!(file_ids(&contents, new), [1]);

        contents.delete(&[1]);
        contents.add(vec![one_file(1, old)]);
        assert_eq!(file_ids(&contents, old), [1, 2]);
        assert!(
            contents.find(new).is_empty(),
            "削除する前の出現が生き返った"
        );
    }

    #[test]
    fn each_key_in_a_bucket_points_at_its_own_node() {
        let high = key_of(0x7700_0000_0000_0009);
        let low = key_of(0x7700_0000_0000_0001);

        let contents = contents_of(vec![file_with(1, &[high, low])]);

        let nodes = |key| -> Vec<u32> { contents.find(key).iter().map(|o| o.node_id).collect() };
        assert_eq!(
            (nodes(high), nodes(low)),
            (vec![0], vec![1]),
            "キーと出現の対応がずれている"
        );
    }

    #[test]
    fn files_given_together_go_into_one_segment_per_bucket() {
        let keys = [
            key_of(0x2200_0000_0000_0003),
            key_of(0x2200_0000_0000_0002),
            key_of(0x2200_0000_0000_0001),
        ];

        let contents = contents_of(vec![
            one_file(1, keys[0]),
            one_file(2, keys[1]),
            one_file(3, keys[2]),
        ]);

        assert_eq!(
            contents.buckets[0x22].len(),
            1,
            "棋譜ごとにセグメントを積んでいる"
        );
        for (file_id, key) in [1, 2, 3].into_iter().zip(keys) {
            assert_eq!(
                file_ids(&contents, key),
                [file_id],
                "キーと棋譜の対応がずれている"
            );
        }
    }

    #[test]
    fn a_bucket_keeps_its_segments_shrinking_by_the_ratio() {
        const FILES: u32 = 1_000;
        let key = key_of(0x2200_0000_0000_0001);

        let mut contents = IndexContents::default();
        for file_id in 1..=FILES {
            contents.add(vec![one_file(file_id, key)]);
            let sizes = sizes(&contents.buckets[0x22]);
            assert!(
                sizes.windows(2).all(|w| w[0] > w[1] * SIZE_RATIO),
                "{file_id} 局目で大きさの並びが崩れた: {sizes:?}"
            );
        }

        assert!(
            contents.buckets[0x22].len() <= 11,
            "セグメントの数が対数に収まっていない"
        );
        assert_eq!(
            file_ids(&contents, key),
            (1..=FILES).collect::<Vec<_>>(),
            "結合したときに出現が消えた"
        );
    }

    #[test]
    fn deleting_hides_the_hits_and_leaves_the_segments() {
        let key = key_of(0x3300_0000_0000_0001);
        let mut contents = contents_of(vec![one_file(1, key), one_file(2, key), one_file(3, key)]);
        let before = sizes(&contents.buckets[0x33]);

        contents.delete(&[]);
        assert_eq!(file_ids(&contents, key), [1, 2, 3]);

        contents.delete(&[1, 3]);
        assert_eq!(
            file_ids(&contents, key),
            [2],
            "まとめて渡した分が落ちていない"
        );
        assert_eq!(sizes(&contents.buckets[0x33]), before);
    }

    #[test]
    fn the_order_of_a_hit_list_does_not_depend_on_the_order_of_adding() {
        let key = key_of(1);
        let together = contents_of((1..=4).rev().map(|id| one_file(id, key)).collect());
        let mut apart = IndexContents::default();
        for file_id in [3, 1, 4, 2] {
            apart.add(vec![one_file(file_id, key)]);
        }

        assert_eq!(file_ids(&together, key), [1, 2, 3, 4]);
        assert_eq!(file_ids(&apart, key), [1, 2, 3, 4]);
    }

    #[test]
    fn a_live_segment_joins_every_segment_without_the_dead() {
        let (a, b) = (key_of(1), key_of(2));
        let mut contents = contents_of((1..=9).map(|id| file_with(id, &[b, a])).collect());
        contents.add(vec![one_file(10, a)]);
        assert!(
            contents.buckets[0].len() > 1,
            "セグメントが1つでは、結合を確認していない"
        );
        contents.delete(&[2]);

        let live: Vec<(u64, FileId)> = contents
            .live_segment(0)
            .iter()
            .map(|(key, occ)| (key.z0, occ.file_id))
            .collect();

        let of = |z0, ids: &[FileId]| ids.iter().map(|id| (z0, *id)).collect::<Vec<_>>();
        assert_eq!(
            live,
            [
                of(1, &[1, 3, 4, 5, 6, 7, 8, 9, 10]),
                of(2, &[1, 3, 4, 5, 6, 7, 8, 9])
            ]
            .concat()
        );
        assert!(contents.live_segment(1).is_empty());
    }

    fn rows(n: u64, file_id: FileId) -> Arc<Segment> {
        let entries: Vec<_> = (0..n).map(|i| (key_of(i), occ_of(file_id, 0))).collect();
        Arc::new(Segment::from_sorted(&entries))
    }

    #[test]
    fn the_tail_is_folded_only_while_it_is_not_small_enough() {
        let files = live_files(&[1, 2]);

        let mut kept = vec![rows(SIZE_RATIO as u64 + 1, 1), rows(1, 2)];
        fold_tail(&mut kept, &files);
        assert_eq!(
            sizes(&kept),
            [SIZE_RATIO + 1, 1],
            "十分に小さい末尾まで結合している"
        );

        let mut folded = vec![rows(SIZE_RATIO as u64, 1), rows(1, 2)];
        fold_tail(&mut folded, &files);
        assert_eq!(
            sizes(&folded),
            [SIZE_RATIO + 1],
            "ちょうど比の大きさで結合していない"
        );
    }

    #[test]
    fn folding_keeps_going_up_the_bucket_and_drops_the_dead() {
        let files = live_files(&[1, 2, 3]);

        let mut segments = vec![rows(4, 1), rows(2, 9), rows(1, 2), rows(1, 3)];
        fold_tail(&mut segments, &files);
        assert_eq!(sizes(&segments), [6]);

        let mut dead = vec![rows(1, 8), rows(1, 9)];
        fold_tail(&mut dead, &files);
        assert!(dead.is_empty(), "空のセグメントが残った");
    }
}
