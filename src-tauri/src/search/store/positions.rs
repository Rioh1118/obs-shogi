//! 1つの棋譜の局面の一覧。局面の識別子の割り当てと、変化の手順を1つの配列に格納する方法を隠蔽する。

use crate::search::position::position_key::PositionKey;
use crate::search::types::{CursorLite, ForkPointer, NodeId};

/// 1つの棋譜の局面の、棋譜の中の位置。`NodeId` は、追加した順の、0から開始する番号である。
#[derive(Debug, Clone, Default)]
pub struct NodeTable {
    nodes: Vec<NodeSpan>,
    forks: Vec<ForkPointer>,
}

/// 1つの局面の手数と、変化の手順の範囲。範囲は `NodeTable` の `forks` の、`fork_start` から `fork_len` 個である。
#[derive(Debug, Clone, Copy)]
pub struct NodeSpan {
    pub tesuu: u32,
    pub fork_start: u32,
    pub fork_len: u16,
}

impl NodeTable {
    /// 局面の位置を追加して、`NodeId` を返す。
    ///
    /// # パニック
    ///
    /// `forks` の長さが `u16::MAX` を超える場合にパニックする。
    pub fn push(&mut self, tesuu: u32, forks: &[ForkPointer]) -> NodeId {
        let node_id = self.nodes.len() as NodeId;
        self.nodes.push(NodeSpan {
            tesuu,
            fork_start: self.forks.len() as u32,
            fork_len: u16::try_from(forks.len()).expect("変化の深さが u16 に収まらない"),
        });
        self.forks.extend_from_slice(forks);
        node_id
    }

    /// 局面の、棋譜の中の位置を返す。`node_id` が表にない場合は `None` を返す。
    pub fn cursor(&self, node_id: NodeId) -> Option<CursorLite> {
        let node = self.nodes.get(node_id as usize)?;
        let start = node.fork_start as usize;
        Some(CursorLite {
            tesuu: node.tesuu,
            fork_pointers: self.forks[start..start + node.fork_len as usize].to_vec(),
        })
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }
}

impl NodeTable {
    /// `spans` と `forks` が返した値から表を作成する。
    ///
    /// # エラー
    ///
    /// 変化の手順の範囲が `forks` の範囲の外にある場合に返す。
    pub fn from_parts(nodes: Vec<NodeSpan>, forks: Vec<ForkPointer>) -> Result<Self, String> {
        let outside = nodes
            .iter()
            .find(|n| n.fork_start as usize + n.fork_len as usize > forks.len());
        match outside {
            Some(n) => Err(format!(
                "fork range {}+{} is out of the fork table (forks {})",
                n.fork_start,
                n.fork_len,
                forks.len()
            )),
            None => Ok(Self { nodes, forks }),
        }
    }

    pub fn spans(&self) -> &[NodeSpan] {
        &self.nodes
    }

    pub fn forks(&self) -> &[ForkPointer] {
        &self.forks
    }
}

/// 1つの棋譜の全部の局面。局面のキーと位置は、同じ `NodeId` で対応する。
#[derive(Debug, Clone, Default)]
pub struct FilePositions {
    nodes: NodeTable,
    keys: Vec<PositionKey>,
}

impl FilePositions {
    /// 局面を1つ追加する。
    ///
    /// # パニック
    ///
    /// `forks` の長さが `u16::MAX` を超える場合にパニックする。
    pub fn push(&mut self, tesuu: u32, forks: &[ForkPointer], key: PositionKey) {
        self.nodes.push(tesuu, forks);
        self.keys.push(key);
    }

    pub fn len(&self) -> usize {
        self.keys.len()
    }

    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    /// `NodeId` の順に、局面のキーと位置を返す。
    pub fn iter(&self) -> impl Iterator<Item = (PositionKey, CursorLite)> + '_ {
        self.keys
            .iter()
            .zip(0..)
            .filter_map(|(key, node_id)| Some((*key, self.nodes.cursor(node_id)?)))
    }

    pub(super) fn into_parts(self) -> (NodeTable, Vec<PositionKey>) {
        (self.nodes, self.keys)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fork(te: u32, fork_index: u32) -> ForkPointer {
        ForkPointer { te, fork_index }
    }

    #[test]
    fn a_pushed_node_reads_back_the_same_path() {
        let paths: Vec<Vec<ForkPointer>> = vec![
            vec![],
            vec![fork(3, 0)],
            vec![fork(3, 0), fork(5, 1)],
            vec![],
            vec![fork(3, 1), fork(8, 2), fork(10, 0)],
        ];

        let mut table = NodeTable::default();
        let ids: Vec<NodeId> = paths
            .iter()
            .zip(0..)
            .map(|(path, tesuu)| table.push(tesuu, path))
            .collect();

        for ((id, path), tesuu) in ids.iter().zip(&paths).zip(0..) {
            let cursor = table.cursor(*id).expect("入れた node_id が読めない");
            assert_eq!((cursor.tesuu, &cursor.fork_pointers), (tesuu, path));
        }
        assert!(
            table.cursor(ids.len() as NodeId).is_none(),
            "表の外の node_id が読めてしまった"
        );
    }

    #[test]
    fn a_fork_range_outside_the_table_is_refused() {
        let mut table = NodeTable::default();
        table.push(0, &[]);
        table.push(9, &[fork(3, 1), fork(8, 2)]);
        let (mut spans, forks) = (table.spans().to_vec(), table.forks().to_vec());

        let back = NodeTable::from_parts(spans.clone(), forks.clone()).expect("戻せない");
        assert_eq!(back.cursor(1), table.cursor(1));

        spans[1].fork_start = 1;
        let error = NodeTable::from_parts(spans, forks).expect_err("表の外を指す範囲を受け入れた");
        assert!(error.contains("out of the fork table"), "{error}");
    }
}
