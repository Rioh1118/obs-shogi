//! 索引に登録した棋譜の一覧。棋譜を検索の対象から除外する判定を隠蔽する。

use std::sync::Arc;

use crate::search::store::positions::NodeTable;
use crate::search::types::{FileId, Gen, Occurrence};

/// 索引に登録した、1つの棋譜のファイル。
#[derive(Debug, Clone)]
pub struct FileEntry {
    pub path: Arc<str>,
    pub generation: Gen,
    pub deleted: bool,
    /// 索引を作成できたかどうか。`false` の場合、このファイルの局面は検索の結果に含まれない。
    ///
    /// 指し手がない棋譜は、追加する局面がないが、`true` である。
    pub indexed: bool,
    pub nodes: Arc<NodeTable>,
}

/// 削除済みを除いた棋譜の数。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileCounts {
    /// 索引を作成できなかった棋譜を含む数
    pub live: u32,
    /// 索引を作成できた棋譜の数
    pub indexed: u32,
}

/// `FileId` から棋譜の項目を取得する表。`FileId` を配列の添字に使用する。
///
/// 削除した棋譜の項目は、削除済みのフラグを付けて残す。
#[derive(Debug, Clone, Default)]
pub struct FileTable {
    by_id: Vec<Option<FileEntry>>,
}

impl FileTable {
    /// 棋譜の項目を返す。削除済みの棋譜の項目も返す。登録していない `file_id` の場合は `None` を返す。
    pub fn get(&self, file_id: FileId) -> Option<&FileEntry> {
        self.by_id.get(file_id as usize)?.as_ref()
    }

    /// 棋譜の項目を登録する。登録済みの場合は置き換える。
    ///
    /// `FileId` までの配列を確保する。キャッシュから読み取った `FileId` は、範囲を検査してから渡す。
    pub fn insert(&mut self, file_id: FileId, entry: FileEntry) {
        let i = file_id as usize;
        if self.by_id.len() <= i {
            self.by_id.resize(i + 1, None);
        }
        self.by_id[i] = Some(entry);
    }

    /// 棋譜を削除済みにして、世代を1増やす。登録していない `file_id` の場合は、何も実行しない。
    pub fn mark_deleted(&mut self, file_id: FileId) {
        if let Some(entry) = self
            .by_id
            .get_mut(file_id as usize)
            .and_then(Option::as_mut)
        {
            entry.deleted = true;
            entry.generation = entry.generation.wrapping_add(1);
        }
    }

    /// 棋譜を読み取り直した場合に使用する世代を返す。登録していない棋譜の場合は、最初の世代の1を返す。
    pub(super) fn next_generation(&self, file_id: FileId) -> Gen {
        self.get(file_id)
            .map_or(1, |entry| entry.generation.wrapping_add(1).max(1))
    }

    /// 出現を、検索の結果に含めるかどうかを返す。
    ///
    /// 登録していない棋譜、削除済みの棋譜、読み取り直して世代が変わった棋譜の場合は `false` を返す。
    #[inline]
    pub fn is_live(&self, occ: &Occurrence) -> bool {
        self.get(occ.file_id)
            .is_some_and(|entry| !entry.deleted && entry.generation == occ.r#gen)
    }

    /// 削除済みを除いた棋譜の数を返す。呼び出すたびに、全部の項目を数える。
    pub fn counts(&self) -> FileCounts {
        let live = || self.iter().filter(|(_, entry)| !entry.deleted);
        FileCounts {
            live: live().count() as u32,
            indexed: live().filter(|(_, entry)| entry.indexed).count() as u32,
        }
    }

    /// `FileId` の昇順に、全部の項目を返す。削除済みの棋譜を含み、登録していない `FileId` を含まない。
    pub fn iter(&self) -> impl Iterator<Item = (FileId, &FileEntry)> {
        self.by_id
            .iter()
            .zip(0..)
            .filter_map(|(entry, file_id)| Some((file_id, entry.as_ref()?)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(deleted: bool, generation: Gen) -> FileEntry {
        FileEntry {
            path: "a.kif".into(),
            generation,
            deleted,
            indexed: true,
            nodes: Arc::default(),
        }
    }

    fn occ(file_id: FileId, r#gen: Gen) -> Occurrence {
        Occurrence {
            file_id,
            r#gen,
            node_id: 0,
        }
    }

    fn table(entries: &[(FileId, FileEntry)]) -> FileTable {
        let mut files = FileTable::default();
        for (file_id, entry) in entries {
            files.insert(*file_id, entry.clone());
        }
        files
    }

    #[test]
    fn deleting_a_file_kills_every_occurrence_recorded_so_far() {
        let mut files = table(&[(1, entry(false, 1))]);
        assert!(files.is_live(&occ(1, 1)));

        files.mark_deleted(1);

        assert!(!files.is_live(&occ(1, 1)), "古い出現が生きている");
        assert_eq!(
            files.get(1).expect("項目まで消してしまっている").generation,
            2,
            "世代が上がっていない"
        );
    }

    #[test]
    fn an_occurrence_from_an_older_generation_is_dropped() {
        let mut files = table(&[(1, entry(false, 1))]);

        files.insert(1, entry(false, 2));

        assert!(!files.is_live(&occ(1, 1)), "古い世代の出現が生きている");
        assert!(files.is_live(&occ(1, 2)), "いまの世代の出現が落ちている");
    }

    #[test]
    fn a_restored_deleted_file_is_dead_even_when_the_generation_matches() {
        assert!(!table(&[(1, entry(true, 2))]).is_live(&occ(1, 2)));
    }

    #[test]
    fn inserting_a_live_entry_brings_a_deleted_file_back() {
        let mut files = table(&[(1, entry(false, 1))]);
        files.mark_deleted(1);

        files.insert(1, entry(false, 2));

        assert!(files.is_live(&occ(1, 2)), "入れ直しても生き返らない");
    }

    #[test]
    fn a_missing_or_out_of_range_file_id_is_never_alive() {
        let files = table(&[(3, entry(false, 1))]);

        for file_id in [0, 1, 2, 9] {
            assert!(!files.is_live(&occ(file_id, 0)), "{file_id} が生きている");
        }
    }

    #[test]
    fn a_reread_file_gets_a_generation_no_occurrence_has() {
        let mut files = table(&[(1, entry(false, 1)), (2, entry(false, u32::MAX))]);
        assert_eq!(files.next_generation(1), 2);
        assert_eq!(files.next_generation(2), 1, "0 は使用しない");
        assert_eq!(files.next_generation(9), 1);

        files.mark_deleted(1);
        assert_eq!(files.next_generation(1), 3);
    }

    #[test]
    fn a_file_that_could_not_be_indexed_is_live_but_not_indexed() {
        let unindexed = FileEntry {
            indexed: false,
            ..entry(false, 1)
        };
        let files = table(&[(1, entry(false, 1)), (2, unindexed)]);

        assert_eq!(
            files.counts(),
            FileCounts {
                live: 2,
                indexed: 1
            }
        );
    }

    #[test]
    fn a_deleted_file_is_not_counted_but_stays_in_the_table() {
        let mut files = table(&[
            (1, entry(false, 1)),
            (2, entry(false, 1)),
            (3, entry(false, 1)),
        ]);

        files.mark_deleted(2);

        assert_eq!(
            files.counts(),
            FileCounts {
                live: 2,
                indexed: 2
            }
        );
        assert_eq!(
            files.iter().map(|(id, _)| id).collect::<Vec<_>>(),
            [1, 2, 3]
        );
    }
}
