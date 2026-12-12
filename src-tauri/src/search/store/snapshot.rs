//! 索引そのもの。**ある瞬間の値**で、書き換えない。
//!
//! 遷移は全部ここの純関数で、`&self` から次の値を作って返す。
//! ロックを知らないので、そのままテストできる。置き換えは
//! [`SnapshotCell`](super::snapshot_cell::SnapshotCell) の仕事。
//!
//! **ここが変わるのは、索引に何が入るかか、引いた結果の並びの規約が変わるとき。**

use std::sync::Arc;

use crate::search::position::position_key::PositionKey;
use crate::search::store::bucket::{
    empty_bucket_segments, empty_buckets, BucketEntries, BucketSegments, FileBucketEntries,
};
use crate::search::store::compaction::fold_tail;
use crate::search::store::file_table::FileTable;
use crate::search::store::node_table::NodeTables;
use crate::search::store::segment::Segment;
use crate::search::types::{FileId, Occurrence};

/// **中身を捨ててよい状態。**
///
/// `IndexSnapshot::restarting` が受ける。`IndexState` を素で受けない理由は
/// そちらの doc に書いてある。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restart {
    /// キャッシュから読み戻す
    Restoring,
    /// 棋譜を1つずつ読んで作り直す
    Building,
}

impl From<Restart> for IndexState {
    fn from(at: Restart) -> Self {
        match at {
            Restart::Restoring => IndexState::Restoring,
            Restart::Building => IndexState::Building,
        }
    }
}

/// 索引がいまどの状態にいるか。**内部の状態で、画面へは出ない。**
///
/// ここから利用者に届くのは `search/query_service.rs` が作る `stale` の真偽1つだけ。
/// 画面が読むのは同名の別型（`search/types.rs` の `IndexState`）で、
/// そちらは payload に手で載せる。**2つは機械では突き合わされていない。**
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexState {
    /// まだ何も無い。プロジェクトを開く前
    Empty,
    /// キャッシュから読み戻している最中
    Restoring,
    /// 棋譜を1つずつ読んで作っている最中
    Building,
    /// 引ける。差分の取り込みも終わっている
    Ready,
    /// 引けるが、ファイルの変更を取り込んでいる最中
    Updating,
}

/// ある瞬間の索引。
///
/// **`file_table` と `node_tables` は `Arc` で写すだけ。**
/// `buckets` は違う —— `[Vec<SegmentArc>; 256]` なので、次の値を作るたびに
/// 256本の `Vec` を確保し直し、載っているセグメントの参照数を全部触る。
/// 遷移を細かく刻むとそのぶん効く。
#[derive(Debug, Clone)]
pub struct IndexSnapshot {
    /// いまどの状態か。書き換えるのは [`Self::with_state`]
    pub state: IndexState,
    /// **この索引の代。** 作り直すたびに上がる（`restarting` と `restored`）。
    ///
    /// 走っている構築が「自分が始めた索引に書いているか」を検査するのに使う。
    /// 2回目の `open` が来ると前の構築は止まらないので、
    /// **代が変わったことに気付けないと、別の索引へ `file_id` を積む。**
    pub epoch: u64,
    /// `file_id` → 棋譜のパスと世代。**生きているかの判定はここ**
    pub file_table: Arc<FileTable>,
    /// `file_id` → その棋譜の節表。ヒットを盤の位置に戻すのに要る
    pub node_tables: Arc<NodeTables>,
    /// 鍵の上位8ビットで振り分けた256本の桶
    pub buckets: BucketSegments,
}

impl Default for IndexSnapshot {
    /// **まだ何も無い索引。** プロジェクトを開く前だけ。
    fn default() -> Self {
        Self {
            state: IndexState::Empty,
            epoch: 0,
            file_table: Arc::new(FileTable::default()),
            node_tables: Arc::new(NodeTables::default()),
            buckets: empty_bucket_segments(),
        }
    }
}

impl IndexSnapshot {
    /// **中身を捨てて、これから作り直す索引。**
    ///
    /// 復元を始めるときと全件構築を始めるときに使う。中身は同じで状態だけ違う。
    ///
    /// **状態を [`Restart`] に絞ってある。** `IndexState` を素で受けると
    /// 「空にして `Ready` を名乗る」が書けてしまい、`query_service` が
    /// `stale = false` を返して**空の結果が「新鮮で正しい」として画面に並ぶ** ——
    /// エラーもログも出ない。捨ててよい状態は2つだけ。
    pub(super) fn restarting(at: Restart, epoch: u64) -> Self {
        Self {
            state: at.into(),
            epoch,
            file_table: Arc::new(FileTable::default()),
            node_tables: Arc::new(NodeTables::default()),
            buckets: empty_bucket_segments(),
        }
    }

    /// 状態だけ差し替える。中身は写すだけ。
    pub fn with_state(&self, state: IndexState) -> Self {
        Self {
            state,
            epoch: self.epoch,
            file_table: self.file_table.clone(),
            node_tables: self.node_tables.clone(),
            buckets: self.buckets.clone(),
        }
    }

    /// キャッシュから読み戻した中身で、丸ごと組み直す。
    ///
    /// **桶の素材を引ける形に直すのがここの仕事。** `BucketEntries` は
    /// 鍵の昇順に並んだ `Vec` で、そのままでは二分探索できない。
    /// [`Segment::new_sorted`] が列に詰め替える。
    ///
    /// 素材が昇順であることは `cache/format.rs` の `decode_all` が
    /// 桶ごとに検査してから渡す（崩れていればキャッシュごと捨てる）。
    ///
    /// 状態は `Updating` で固定。理由は [`IndexStore::install_restored`]
    /// （`store/index_store.rs`）。
    pub(super) fn restored(
        file_table: FileTable,
        node_tables: NodeTables,
        mut entries: BucketEntries,
        epoch: u64,
    ) -> Self {
        let buckets: BucketSegments = std::array::from_fn(|i| {
            let v = std::mem::take(&mut entries[i]);
            if v.is_empty() {
                Vec::new()
            } else {
                vec![Arc::new(Segment::new_sorted(v))]
            }
        });

        Self {
            state: IndexState::Updating,
            epoch,
            file_table: Arc::new(file_table),
            node_tables: Arc::new(node_tables),
            buckets,
        }
    }

    /// 読み終えた棋譜たちを取り込んだ、次の索引。**積み増す。置き換えではない。**
    ///
    /// 渡された棋譜は、桶ごとに1本のセグメントにまとめて積む。積んだ桶は
    /// `store/compaction.rs` の `fold_tail` で末尾の大きさの近いものだけを合流させる。
    ///
    /// 状態は変えない。取り込みの最中がどの状態かは呼び出し側が決める。
    pub fn with_files(&self, items: Vec<FileBucketEntries>) -> Self {
        let mut file_table = (*self.file_table).clone();
        let mut node_tables = (*self.node_tables).clone();
        let mut incoming = empty_buckets();

        for (file_entry, nt, by_bucket) in items {
            node_tables.upsert(file_entry.file_id, nt);
            file_table.upsert(file_entry);

            for (to, from) in incoming.iter_mut().zip(by_bucket) {
                to.extend(from);
            }
        }

        let mut buckets = self.buckets.clone();
        for (segs, mut entries) in buckets.iter_mut().zip(incoming) {
            if entries.is_empty() {
                continue;
            }
            entries.sort_by_key(|(k, _)| *k);
            segs.push(Arc::new(Segment::new_sorted(entries)));
            fold_tail(segs, &file_table);
        }

        Self {
            state: self.state,
            epoch: self.epoch,
            file_table: Arc::new(file_table),
            node_tables: Arc::new(node_tables),
            buckets,
        }
    }

    /// その棋譜を消したことにした、次の索引。
    ///
    /// **桶からは消さない。** 出現は残ったまま、検索のたびに
    /// `is_occ_alive` で弾かれる。実際に消えるのはその桶をコンパクションするとき。
    /// 節表も残す —— `file_id` は使い回さないので、消しても空きが埋まらない。
    /// **代償はある**（`docs/state-transitions/search.md` の「出現ゼロの節表」）。
    pub fn with_tombstone(&self, file_id: FileId) -> Self {
        self.with_tombstones(&[file_id])
    }

    /// まとめて消したことにした、次の索引。
    ///
    /// **1件ずつ [`Self::with_tombstone`] を呼ばない。** 呼ぶたびに `FileTable` を
    /// 丸ごと複製するので、削除の件数 × 索引のファイル数になり、
    /// しかもその間ずっと `SnapshotCell` の書き込みロックを取り直す
    /// ——`snapshot_cell` の doc どおり、その長さがそのまま読みの待ちになる。
    ///
    /// 空なら中身は変わらないが、**呼び出し側には新しい索引が返る**。
    /// 代の確認は呼び出し側（`update_if_epoch`）の仕事なので、ここでは判断しない。
    pub fn with_tombstones(&self, file_ids: &[FileId]) -> Self {
        let mut file_table = (*self.file_table).clone();
        for &file_id in file_ids {
            file_table.tombstone(file_id);
        }

        Self {
            state: self.state,
            epoch: self.epoch,
            file_table: Arc::new(file_table),
            node_tables: self.node_tables.clone(),
            buckets: self.buckets.clone(),
        }
    }

    /// 鍵に完全一致する出現を、**生きているものだけ**返す。
    ///
    /// 並びは `(file_id, gen, node_id)` 昇順。**桶の中のセグメントが何本に
    /// 割れていても同じ順で出る。** 割れ方は取り込みの刻み方（`store/compaction.rs` の `fold_tail`）で
    /// 決まる内部の都合なので、利用者の一覧の順がそれで変わってはいけない。
    ///
    /// **並べ替えが要る。** セグメントの中は鍵の昇順でしか並んでおらず
    /// （`store/bucket.rs` が鍵だけで安定ソートする）、同じ鍵の区間の中は
    /// 取り込んだ順のまま。合流だけでは順序を作れない。
    ///
    /// 生存判定は `FileTable::is_occ_alive`。削除された棋譜と、
    /// 作り直されて世代が上がった棋譜の古い出現がここで落ちる。
    pub fn search_occurrences_by_key(&self, key: PositionKey) -> Vec<Occurrence> {
        let segs = &self.buckets[key.bucket() as usize];

        let mut out: Vec<Occurrence> = Vec::new();
        for seg in segs {
            let (lo, hi) = seg.range_by_key(key);
            out.reserve(hi - lo);
            for i in lo..hi {
                let occ = seg.occ_at(i);
                if self.file_table.is_occ_alive(occ.file_id, occ.r#gen) {
                    out.push(occ);
                }
            }
        }

        out.sort_unstable_by_key(|o| (o.file_id, o.r#gen, o.node_id));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::compaction::SIZE_RATIO;
    use crate::search::store::fixtures::*;

    /// **取り込みは積み増す。置き換えない。**
    ///
    /// `with_files` を2回呼んだあと、1回目のファイルのヒットも残ること。
    #[test]
    fn with_files_adds_to_what_is_already_there() {
        let k = key_of(0x1100_0000_0000_0001);
        let snap = IndexSnapshot::default()
            .with_files(vec![one_file(1, k, 0)])
            .with_files(vec![one_file(2, k, 0)]);

        let got: Vec<u32> = snap
            .search_occurrences_by_key(k)
            .iter()
            .map(|o| o.file_id)
            .collect();

        assert_eq!(got, vec![1, 2], "先に入れたファイルが消えている");
        assert!(snap.node_tables.get(1).is_some(), "節表も残ること");
        assert!(snap.node_tables.get(2).is_some());
    }

    /// **1ファイルの中で同じ桶に複数件あっても、鍵の昇順で引ける。**
    ///
    /// 素材を鍵の降順で渡す —— `bucketize_entries` の並べ替えを消すと
    /// `Segment::new_sorted` の検査が落ちる。
    #[test]
    fn several_keys_in_one_bucket_are_ordered_by_the_maker() {
        // 上位8ビットが同じ = 同じ桶
        let hi = key_of(0x7700_0000_0000_0009);
        let lo = key_of(0x7700_0000_0000_0001);

        let snap = IndexSnapshot::default().with_files(vec![file_with(1, &[(hi, 1), (lo, 0)])]);

        assert_eq!(snap.search_occurrences_by_key(lo).len(), 1);
        assert_eq!(snap.search_occurrences_by_key(hi).len(), 1);
        assert_eq!(
            snap.search_occurrences_by_key(lo)[0].node_id,
            0,
            "鍵と出現の対応がずれている"
        );
    }

    /// 一緒に渡した棋譜は、桶ごとに1本のセグメントになる。
    ///
    /// 1局ずつ積むと、桶ごとに局の数だけ小さいセグメントが増える。
    /// 題材は後の棋譜ほど小さい鍵にする —— つなげただけで並べ直さないと、
    /// `Segment::new_sorted` の昇順の検査が落ちる。
    #[test]
    fn files_given_together_go_into_one_segment_per_bucket() {
        let keys = [
            key_of(0x2200_0000_0000_0003),
            key_of(0x2200_0000_0000_0002),
            key_of(0x2200_0000_0000_0001),
        ];
        let b = keys[0].bucket() as usize;

        let snap = IndexSnapshot::default().with_files(vec![
            one_file(1, keys[0], 0),
            one_file(2, keys[1], 0),
            one_file(3, keys[2], 0),
        ]);

        assert_eq!(snap.buckets[b].len(), 1, "棋譜ごとにセグメントを積んでいる");
        for (want, k) in [1, 2, 3].into_iter().zip(keys) {
            let got: Vec<u32> = snap
                .search_occurrences_by_key(k)
                .iter()
                .map(|o| o.file_id)
                .collect();
            assert_eq!(got, vec![want], "鍵と棋譜の対応がずれている");
        }
    }

    /// 1局ずつ取り込み続けても、桶のセグメントは前ほど大きい並びに保たれる。
    ///
    /// 前の1本は後ろの1本の `SIZE_RATIO` 倍より大きい。だから本数は行数の対数で済む
    /// （1,000行なら 2 を底として 10 本と少し）。本数で区切る作りに戻すと、
    /// しきい値までは並びが崩れたまま積まれるので落ちる。
    #[test]
    fn a_bucket_keeps_its_segments_shrinking_by_the_ratio() {
        let k = key_of(0x2200_0000_0000_0001);
        let b = k.bucket() as usize;
        const FILES: u32 = 1_000;

        let mut snap = IndexSnapshot::default();
        for id in 1..=FILES {
            snap = snap.with_files(vec![one_file(id, k, 0)]);
            let sizes: Vec<usize> = snap.buckets[b].iter().map(|s| s.len()).collect();
            assert!(
                sizes.windows(2).all(|w| w[0] > w[1] * SIZE_RATIO),
                "{id} 局目で大きさの並びが崩れた: {sizes:?}"
            );
        }

        assert!(
            snap.buckets[b].len() <= 11,
            "本数が対数に収まっていない: {}",
            snap.buckets[b].len()
        );
        assert_eq!(
            snap.search_occurrences_by_key(k).len(),
            FILES as usize,
            "合流したときに出現が消えた"
        );
    }

    /// **墓標を立てても、桶と節表はそのまま残る。**
    ///
    /// 消えるのは検索の結果だけ。桶から実際に消えるのはその桶をコンパクションするとき
    /// （`store/compaction.rs`）。節表を残すのは `docs/state-transitions/search.md`
    /// の「出現ゼロの節表」の前提になっている。
    #[test]
    fn a_tombstone_hides_the_hits_but_keeps_the_tables() {
        let k = key_of(0x3300_0000_0000_0001);
        let b = k.bucket() as usize;
        let snap = IndexSnapshot::default().with_files(vec![one_file(1, k, 0), one_file(2, k, 0)]);
        let segments_before = snap.buckets[b].len();

        let after = snap.with_tombstone(1);

        let got: Vec<u32> = after
            .search_occurrences_by_key(k)
            .iter()
            .map(|o| o.file_id)
            .collect();
        assert_eq!(got, vec![2], "墓標を立てた棋譜のヒットが残っている");
        assert_eq!(
            after.buckets[b].len(),
            segments_before,
            "桶から消してしまっている"
        );
        assert!(
            after.node_tables.get(1).is_some(),
            "節表まで落としてしまっている"
        );
    }

    /// **まとめて渡した分だけが落ち、桶と節表は残る。**
    ///
    /// 1件ずつ渡したのと同じ結果になること。1件ずつにすると、削除の件数 × 索引の
    /// ファイル数ぶんの複製になる（`with_tombstones` の doc）。
    #[test]
    fn tombstoning_many_at_once_matches_doing_them_one_at_a_time() {
        let k = key_of(0x3300_0000_0000_0001);
        let b = k.bucket() as usize;
        let snap = IndexSnapshot::default().with_files(vec![
            one_file(1, k, 0),
            one_file(2, k, 0),
            one_file(3, k, 0),
        ]);
        let segments_before = snap.buckets[b].len();

        let at_once = snap.with_tombstones(&[1, 3]);
        let one_by_one = snap.with_tombstone(1).with_tombstone(3);

        let alive = |s: &IndexSnapshot| -> Vec<u32> {
            s.search_occurrences_by_key(k)
                .iter()
                .map(|o| o.file_id)
                .collect()
        };
        assert_eq!(alive(&at_once), vec![2], "まとめて渡した分が落ちていない");
        assert_eq!(
            alive(&at_once),
            alive(&one_by_one),
            "まとめて渡すと1件ずつと結果が違う"
        );
        assert_eq!(
            at_once.buckets[b].len(),
            segments_before,
            "桶から消してしまっている"
        );
        assert!(
            at_once.node_tables.get(1).is_some(),
            "節表まで落としてしまっている"
        );
    }

    /// **空で渡しても中身は変わらない。**
    ///
    /// 差分0の回に呼ばれても、生きている棋譜が消えないこと。
    #[test]
    fn tombstoning_nothing_keeps_every_hit() {
        let k = key_of(0x3300_0000_0000_0001);
        let snap = IndexSnapshot::default().with_files(vec![one_file(1, k, 0), one_file(2, k, 0)]);

        let after = snap.with_tombstones(&[]);

        let got: Vec<u32> = after
            .search_occurrences_by_key(k)
            .iter()
            .map(|o| o.file_id)
            .collect();
        assert_eq!(got, vec![1, 2], "何も渡していないのにヒットが減っている");
    }

    /// **状態だけ差し替えても中身は動かない。**
    #[test]
    fn with_state_leaves_everything_else_alone() {
        let k = key_of(0x4400_0000_0000_0001);
        let snap = IndexSnapshot::default().with_files(vec![one_file(1, k, 0)]);

        let ready = snap.with_state(IndexState::Ready);

        assert_eq!(ready.state, IndexState::Ready);
        assert_eq!(ready.search_occurrences_by_key(k).len(), 1);
        assert!(ready.node_tables.get(1).is_some());
    }

    /// **作り直しの起点は空で、状態は名乗ったとおり。**
    ///
    /// 状態を `at.into()` と書くと `From<Restart>` を両辺が通るので、
    /// あの impl の2本のマッチアームを入れ替えても緑になる。**具体の状態で書く。**
    #[test]
    fn restarting_starts_from_an_empty_index() {
        let k = key_of(0x5500_0000_0000_0001);

        for (at, want) in [
            (Restart::Restoring, IndexState::Restoring),
            (Restart::Building, IndexState::Building),
        ] {
            let fresh = IndexSnapshot::restarting(at, 1);
            assert!(fresh.search_occurrences_by_key(k).is_empty());
            assert!(fresh.node_tables.get(1).is_none());
            assert_eq!(fresh.state, want, "{at:?} が別の状態を名乗っている");
        }
    }

    /// **同じ検索の結果が、セグメントの本数によらず同じ順で出ること。**
    ///
    /// 桶が何本に割れるかは取り込みの刻み方で決まる内部の都合。
    /// **利用者の一覧の順がそれで変わってはいけない。**
    ///
    /// 題材は `file_id` の降順で詰める —— 昇順で詰めると、
    /// 並べ替えを消しても偶然通る。
    #[test]
    fn the_order_of_a_hit_list_does_not_depend_on_how_the_bucket_is_split() {
        let key = PositionKey { z0: 1, z1: 1 };
        let ft = alive_of(&[1, 2, 3, 4]);

        // 1本のセグメントに、同じ鍵の出現を file_id 降順で詰める
        let one = Segment::new_sorted(vec![
            (key, occ_of(4, 0)),
            (key, occ_of(3, 0)),
            (key, occ_of(2, 0)),
            (key, occ_of(1, 0)),
        ]);
        let mut buckets = empty_bucket_segments();
        buckets[key.bucket() as usize] = vec![Arc::new(one)];
        let snap1 = IndexSnapshot {
            state: IndexState::Ready,
            epoch: 0,
            file_table: Arc::new(ft.clone()),
            node_tables: Arc::new(NodeTables::default()),
            buckets,
        };
        let got1: Vec<u32> = snap1
            .search_occurrences_by_key(key)
            .iter()
            .map(|o| o.file_id)
            .collect();

        // 同じ中身を2本に割る
        let a = Segment::new_sorted(vec![(key, occ_of(4, 0)), (key, occ_of(3, 0))]);
        let b = Segment::new_sorted(vec![(key, occ_of(2, 0)), (key, occ_of(1, 0))]);
        let mut buckets = empty_bucket_segments();
        buckets[key.bucket() as usize] = vec![Arc::new(a), Arc::new(b)];
        let snap2 = IndexSnapshot {
            state: IndexState::Ready,
            epoch: 0,
            file_table: Arc::new(ft),
            node_tables: Arc::new(NodeTables::default()),
            buckets,
        };
        let got2: Vec<u32> = snap2
            .search_occurrences_by_key(key)
            .iter()
            .map(|o| o.file_id)
            .collect();

        assert_eq!(got2, vec![1, 2, 3, 4], "2本のとき file_id 昇順でない");
        assert_eq!(got1, got2, "本数で並びが変わる");
    }
}
