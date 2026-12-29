//! 索引のキャッシュ。索引をバイト列に変換する形式と、キャッシュの名前を作成する方法を隠蔽する。
//! 保存する場所と圧縮の方法は、`crate::storage` が決定する。

mod bytes;
pub mod checkpoint;
mod format;
