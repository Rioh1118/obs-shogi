//! 棋譜ごとの、ノードの識別子と、棋譜の中の位置の対応。変化の手順を1つの配列に格納する方法を隠蔽する。

use std::sync::Arc;

use crate::search::types::{CursorLite, FileId, ForkPointer};

pub type NodeTableArc = Arc<NodeTable>;

/// 全部の棋譜のノードの表。`FileId` を配列の添字に使用する。
///
/// 削除された棋譜のノードの表も残る。棋譜が検索の対象かどうかは、`FileTable::is_occ_alive` で判定する。
#[derive(Debug, Clone, Default)]
pub struct NodeTables {
    by_id: Vec<Option<NodeTableArc>>,
}

impl NodeTables {
    pub fn get(&self, file_id: FileId) -> Option<&NodeTableArc> {
        self.by_id.get(file_id as usize)?.as_ref()
    }

    /// `file_id` のノードの表を登録する。登録済みの場合は、前の表を置き換える。
    pub fn upsert(&mut self, file_id: FileId, nt: NodeTableArc) {
        let idx = file_id as usize;
        if self.by_id.len() <= idx {
            self.by_id.resize_with(idx + 1, || None);
        }
        self.by_id[idx] = Some(nt);
    }

    /// `FileId` の昇順に、全部の要素を返す。要素の位置は `FileId` と等しい。登録していない `FileId` の要素は `None` である。
    pub fn by_id_iter(&self) -> impl Iterator<Item = &Option<NodeTableArc>> {
        self.by_id.iter()
    }
}

/// 1つの棋譜のノードの表。`NodeId` は `nodes` の添字である。
#[derive(Debug, Clone, Default)]
pub struct NodeTable {
    pub nodes: Vec<NodeCursor>,
    pub forks: Vec<ForkPtr>,
}

impl NodeTable {
    pub fn empty() -> Self {
        Self::default()
    }

    /// ノードの、棋譜の中の位置を返す。ノード、または変化の範囲が表にない場合は `None` を返す。
    pub fn cursor_lite(&self, node_id: u32) -> Option<CursorLite> {
        let n = self.nodes.get(node_id as usize)?;
        let off = n.fork_off as usize;
        let len = n.fork_len as usize;

        let slice = self.forks.get(off..off + len)?;

        let mut fps = Vec::with_capacity(len);
        for p in slice {
            fps.push(ForkPointer {
                te: p.te,
                fork_index: p.fork_index,
            });
        }

        Some(CursorLite {
            tesuu: n.tesuu,
            fork_pointers: fps,
        })
    }
}

/// 1つのノードの手数と、変化の手順の範囲。範囲は `NodeTable` の `forks` の、`fork_off` から `fork_len` 個である。
#[derive(Debug, Clone, Copy)]
pub struct NodeCursor {
    pub tesuu: u32,
    pub fork_off: u32,
    pub fork_len: u16,
}

#[derive(Debug, Clone, Copy)]
pub struct ForkPtr {
    pub te: u32,
    pub fork_index: u32,
}

/// 1つの棋譜のノードの表を、ノードを順に追加して作成する値。
#[derive(Debug, Default)]
pub struct NodeTableBuilder {
    nodes: Vec<NodeCursor>,
    forks: Vec<ForkPtr>,
}

impl NodeTableBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    /// ノードを追加して、`NodeId` を返す。`NodeId` は、0から追加した順に割り当てる。
    ///
    /// `fork_path` の長さは `u16::MAX` 以下である必要がある。
    ///
    /// # パニック
    ///
    /// デバッグビルドで、`fork_path` の長さが `u16::MAX` を超える場合にパニックする。
    /// リリースビルドではパニックしないで、短い `fork_path` として格納する。
    pub fn push_node(&mut self, tesuu: u32, fork_path: &[ForkPointer]) -> u32 {
        let node_id = self.nodes.len() as u32;

        let off = self.forks.len() as u32;
        let len = fork_path.len();
        debug_assert!(len <= u16::MAX as usize);

        for p in fork_path {
            self.forks.push(ForkPtr {
                te: p.te,
                fork_index: p.fork_index,
            });
        }

        self.nodes.push(NodeCursor {
            tesuu,
            fork_off: off,
            fork_len: len as u16,
        });

        node_id
    }

    pub fn finish(self) -> NodeTable {
        NodeTable {
            nodes: self.nodes,
            forks: self.forks,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fp(te: u32, fork_index: u32) -> ForkPointer {
        ForkPointer { te, fork_index }
    }

    #[test]
    fn push_node_keeps_every_fork_range_inside_the_table() {
        let mut b = NodeTableBuilder::new();
        b.push_node(0, &[]);
        b.push_node(3, &[fp(3, 0)]);
        b.push_node(7, &[fp(3, 0), fp(5, 1)]);
        b.push_node(9, &[]);
        b.push_node(11, &[fp(3, 1), fp(8, 2), fp(10, 0)]);

        let nt = b.finish();
        let forks = nt.forks.len();
        for (node_id, n) in nt.nodes.iter().enumerate() {
            assert!(
                n.fork_off as usize + n.fork_len as usize <= forks,
                "node {node_id} の範囲 {}+{} が分岐の表 {forks} を超える",
                n.fork_off,
                n.fork_len
            );
        }
    }

    #[test]
    fn push_node_returns_an_id_that_reads_back_the_same_path() {
        let paths: Vec<Vec<ForkPointer>> = vec![
            vec![],
            vec![fp(3, 0)],
            vec![fp(3, 0), fp(5, 1)],
            vec![],
            vec![fp(3, 1), fp(8, 2), fp(10, 0)],
        ];

        let mut b = NodeTableBuilder::new();
        let ids: Vec<u32> = paths
            .iter()
            .enumerate()
            .map(|(i, p)| b.push_node(i as u32, p))
            .collect();
        let nt = b.finish();

        for (i, id) in ids.iter().enumerate() {
            let c = nt.cursor_lite(*id).expect("入れた node_id が読めない");
            assert_eq!(c.tesuu, i as u32);
            assert_eq!(c.fork_pointers.len(), paths[i].len(), "node {id} の長さ");
            for (got, want) in c.fork_pointers.iter().zip(&paths[i]) {
                assert_eq!((got.te, got.fork_index), (want.te, want.fork_index));
            }
        }

        assert!(
            nt.cursor_lite(ids.len() as u32).is_none(),
            "表の外の node_id が読めてしまった"
        );
    }
}
