//! メモリに保持する索引。局面の格納の方法と、索引を置き換えるロックを隠蔽する。

pub mod contents;
pub mod file_table;
#[cfg(test)]
pub(in crate::search) mod fixtures;
pub mod index_store;
pub mod positions;
pub mod segment;
