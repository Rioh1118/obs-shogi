//! メモリに保持する索引。局面の格納の方法と、索引を置き換えるロックを隠蔽する。

pub mod bucket;
pub(in crate::search) mod compaction;
pub mod file_table;
#[cfg(test)]
mod fixtures;
pub mod index_store;
pub mod node_table;
pub mod segment;
pub mod snapshot;
pub mod snapshot_cell;
