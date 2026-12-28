//! 索引に登録した棋譜の一覧。棋譜を検索の対象から除外する判定と、列ごとの配置を隠蔽する。

use std::sync::Arc;

use crate::search::types::{FileEntry, FileId, Gen};

/// `FileId` から、棋譜のパス、世代、状態を取得する表。`FileId` を配列の添字に使用する。
///
/// 削除した棋譜の項目は、削除済みのフラグを付けて残す。
#[derive(Debug, Clone, Default)]
pub struct FileTable {
    gens: Vec<Gen>,
    deleted: Vec<bool>,
    paths: Vec<Option<Arc<str>>>,
    indexed: Vec<bool>,
}

impl FileTable {
    fn ensure(&mut self, file_id: FileId) {
        let i = file_id as usize;
        if self.gens.len() <= i {
            self.gens.resize(i + 1, 0);
            self.deleted.resize(i + 1, false);
            self.paths.resize(i + 1, None);
            self.indexed.resize(i + 1, false);
        }
    }

    /// 棋譜の項目を返す。削除済みの棋譜の項目も返す。登録していない `file_id` の場合は `None` を返す。
    pub fn get(&self, file_id: FileId) -> Option<FileEntry> {
        let i = file_id as usize;
        let path = self.paths.get(i)?.as_ref()?;
        Some(FileEntry {
            file_id,
            path: path.to_string(),
            deleted: self.deleted[i],
            indexed: self.indexed[i],
            r#gen: self.gens[i],
        })
    }

    /// 棋譜のパスを返す。削除済みの棋譜のパスも返す。
    pub fn get_path(&self, file_id: FileId) -> Option<&str> {
        let i = file_id as usize;
        self.paths.get(i)?.as_deref()
    }

    /// 棋譜の項目を登録する。登録済みの場合は、削除済みのフラグを含む全部の値を置き換える。
    ///
    /// `FileId` までの配列を確保する。キャッシュから読み取った `FileId` は、範囲を検査してから渡す。
    pub fn upsert(&mut self, entry: FileEntry) {
        self.ensure(entry.file_id);
        let i = entry.file_id as usize;
        self.gens[i] = entry.r#gen;
        self.deleted[i] = entry.deleted;
        self.paths[i] = Some(Arc::from(entry.path));
        self.indexed[i] = entry.indexed;
    }

    /// 棋譜を削除済みにして、世代を1増やす。項目とパスは残す。登録していない `file_id` の場合は、何も実行しない。
    ///
    /// 索引にある出現は、世代が一致しなくなるので、`is_occ_alive` が `false` になる。
    pub fn tombstone(&mut self, file_id: FileId) {
        let i = file_id as usize;
        if i < self.gens.len() && self.paths[i].is_some() {
            self.deleted[i] = true;
            self.gens[i] = self.gens[i].wrapping_add(1);
        }
    }

    /// `occ_gen` の世代の出現を、検索の結果に含めるかどうかを返す。
    ///
    /// 登録していない棋譜、削除済みの棋譜、読み取り直して世代が変わった棋譜の場合は `false` を返す。
    #[inline]
    pub fn is_occ_alive(&self, file_id: FileId, occ_gen: Gen) -> bool {
        let i = file_id as usize;
        i < self.gens.len()
            && self.paths[i].is_some()
            && !self.deleted[i]
            && self.gens[i] == occ_gen
    }

    /// 登録した棋譜の数を返す。削除済みの棋譜を含む。呼び出すたびに、全部の項目を数える。
    pub fn len(&self) -> usize {
        self.paths.iter().filter(|p| p.is_some()).count()
    }

    /// 削除済みを除いた棋譜の数を返す。索引を作成できなかった棋譜を含む。呼び出すたびに、全部の項目を数える。
    pub fn live_len(&self) -> usize {
        self.paths
            .iter()
            .zip(self.deleted.iter())
            .filter(|(p, d)| p.is_some() && !**d)
            .count()
    }

    /// 削除済みを除いた棋譜のうち、索引を作成できた棋譜の数を返す。呼び出すたびに、全部の項目を数える。
    pub fn indexed_len(&self) -> usize {
        self.paths
            .iter()
            .zip(self.deleted.iter())
            .zip(self.indexed.iter())
            .filter(|((p, d), ix)| p.is_some() && !**d && **ix)
            .count()
    }

    /// 棋譜を1件も登録していない場合に `true` を返す。削除済みの棋譜がある場合は `false` を返す。
    pub fn is_empty(&self) -> bool {
        !self.paths.iter().any(|p| p.is_some())
    }

    /// `FileId` の昇順に、全部の項目を返す。削除済みの棋譜を含み、登録していない `FileId` を含まない。
    pub fn iter_all(&self) -> impl Iterator<Item = (FileId, FileEntry)> + '_ {
        self.paths.iter().enumerate().filter_map(move |(i, path)| {
            let path = path.as_ref()?;
            let file_id = i as FileId;
            Some((
                file_id,
                FileEntry {
                    file_id,
                    path: path.to_string(),
                    deleted: self.deleted[i],
                    indexed: self.indexed[i],
                    r#gen: self.gens[i],
                },
            ))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(file_id: FileId, deleted: bool, r#gen: Gen) -> FileEntry {
        FileEntry {
            file_id,
            path: format!("{file_id}.kif"),
            deleted,
            indexed: true,
            r#gen,
        }
    }

    #[test]
    fn a_tombstone_kills_every_occurrence_recorded_so_far() {
        let mut ft = FileTable::default();
        ft.upsert(entry(1, false, 1));
        assert!(ft.is_occ_alive(1, 1));

        ft.tombstone(1);

        assert!(!ft.is_occ_alive(1, 1), "古い出現が生きている");
        assert!(ft.get(1).is_some(), "項目まで消してしまっている");
        assert_eq!(ft.get(1).expect("消えた").r#gen, 2, "世代が上がっていない");
    }

    #[test]
    fn an_occurrence_from_an_older_generation_is_dropped() {
        let mut ft = FileTable::default();
        ft.upsert(entry(1, false, 1));

        ft.upsert(entry(1, false, 2));

        assert!(!ft.is_occ_alive(1, 1), "古い世代の出現が生きている");
        assert!(ft.is_occ_alive(1, 2), "いまの世代の出現が落ちている");
    }

    #[test]
    fn a_restored_tombstone_is_caught_by_the_deleted_column_alone() {
        let mut ft = FileTable::default();
        ft.upsert(entry(1, true, 2));

        assert!(
            !ft.is_occ_alive(1, 2),
            "世代が合う出現を、消済みの棋譜に対して生かしている"
        );
    }

    #[test]
    fn upserting_a_live_entry_clears_the_tombstone() {
        let mut ft = FileTable::default();
        ft.upsert(entry(1, false, 1));
        ft.tombstone(1);

        ft.upsert(entry(1, false, 2));

        assert!(ft.is_occ_alive(1, 2), "入れ直しても生き返らない");
    }

    #[test]
    fn a_missing_or_out_of_range_file_id_is_never_alive() {
        let mut ft = FileTable::default();
        ft.upsert(entry(3, false, 1));

        assert!(!ft.is_occ_alive(0, 0), "未使用の slot 0 が生きている");
        assert!(!ft.is_occ_alive(1, 0), "欠番が生きている");
        assert!(!ft.is_occ_alive(2, 0), "欠番が生きている");
        assert!(!ft.is_occ_alive(9, 0), "範囲外が生きている");
    }

    #[test]
    fn a_tombstoned_file_still_counts() {
        let mut ft = FileTable::default();
        assert!(ft.is_empty());

        ft.upsert(entry(1, false, 1));
        ft.tombstone(1);

        assert_eq!(ft.len(), 1, "消された棋譜を数えていない");
        assert!(!ft.is_empty(), "消された棋譜だけの表を空と言っている");
    }

    #[test]
    fn a_file_that_could_not_be_indexed_is_live_but_not_indexed() {
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "ok.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });
        ft.upsert(FileEntry {
            file_id: 2,
            path: "broken.kif".to_owned(),
            deleted: false,
            indexed: false,
            r#gen: 1,
        });

        assert_eq!(ft.live_len(), 2, "表には両方載る");
        assert_eq!(ft.indexed_len(), 1, "組めなかった棋譜を数えている");
    }

    #[test]
    fn a_tombstone_is_not_counted_as_indexed() {
        let mut ft = FileTable::default();
        ft.upsert(FileEntry {
            file_id: 1,
            path: "a.kif".to_owned(),
            deleted: false,
            indexed: true,
            r#gen: 1,
        });
        ft.tombstone(1);
        assert_eq!(ft.indexed_len(), 0, "消した棋譜を数えている");
    }

    #[test]
    fn a_tombstone_leaves_len_but_not_live_len() {
        let mut ft = FileTable::default();
        for id in 1..=3u32 {
            ft.upsert(FileEntry {
                file_id: id,
                path: format!("/w/{id}.kif"),
                deleted: false,
                indexed: true,
                r#gen: 1,
            });
        }
        assert_eq!(ft.len(), 3);
        assert_eq!(ft.live_len(), 3);

        ft.tombstone(2);

        assert_eq!(ft.len(), 3, "`len` は墓標を数えない形に変わっている");
        assert_eq!(ft.live_len(), 2, "`live_len` が墓標を数えている");
    }
}
