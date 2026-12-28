//! `.db` を読み取るときの上限。

/// 1行の長さの上限（バイト）。
pub(super) const MAX_LINE_BYTES: usize = oxshogi_book::DEFAULT_MAX_LINE_BYTES;

/// 展開した後のメモリの使用量の、見積もりの上限（バイト）。
// TODO(#274): 同じ指し手の文字列を共有して、メモリの使用量を減らす。
// TODO(#197): 開いている間の進捗の表示と、中断の操作を追加する。
pub(super) const MAX_EXPANDED_BYTES: u64 = oxshogi_book::DEFAULT_MAX_EXPANDED_BYTES;

/// 開けるファイルの大きさの上限（バイト）。メモリの使用量の上限は `MAX_EXPANDED_BYTES` である。
///
/// `.db` は SQLite のデータベースにも使用される拡張子なので、内容を読み取る前に、大きさで拒否する。
pub(crate) const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
