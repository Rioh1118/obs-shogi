//! やねうら王のテキストの定跡（`.db`）の読み取り。全体をメモリに展開する処理と、失敗の文の作成を隠蔽する。

mod failure;
#[cfg(test)]
mod tests;

use std::fs::File;
use std::io::{BufRead, BufReader, Seek};
use std::path::Path;

use oxshogi_book::{read_yaneuraou_db, Book, BookKey, DbLimits, ExpandedBook};

use self::failure::DbSource;
use crate::book::error::BookError;
use crate::book::text::truncate_path;

/// 開けるファイルの大きさの上限（バイト）。メモリの使用量の上限は `LIMITS` の `max_expanded_bytes` である。
///
/// `.db` は SQLite のデータベースにも使用される拡張子なので、内容を読み取る前に、大きさで拒否する。
pub(super) const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024 * 1024;

// TODO(#274): 同じ指し手の文字列を共有して、メモリの使用量を減らす。
// TODO(#197): 開いている間の進捗の表示と、中断の操作を追加する。
const LIMITS: DbLimits = DbLimits {
    max_line_bytes: oxshogi_book::DEFAULT_MAX_LINE_BYTES,
    max_expanded_bytes: oxshogi_book::DEFAULT_MAX_EXPANDED_BYTES,
};

/// メモリに展開した `.db`。検索のときに、ファイルを読み取らない。
pub(super) struct YaneuraouDb(ExpandedBook);

impl YaneuraouDb {
    /// `.db` の全体を同期で読み取って展開する。`size` は、失敗の文に含めるファイルの大きさである。
    ///
    /// 値を読み取れないフィールドは `None` にして、処理を続ける。
    ///
    /// # エラー
    ///
    /// 読み取れない場合は OS のエラー、行または局面の数が形式の規則に一致しない場合は `InvalidContent`、
    /// 展開後の見積もりが上限を超える場合は `TooLarge` を返す。
    pub(super) fn open(path: &Path, size: u64) -> Result<Self, BookError> {
        let expanded = expand(BufReader::new(File::open(path)?), size, &LIMITS)?;
        log_irregularities(path, &expanded);
        Ok(Self(expanded))
    }

    pub(super) fn book(&self) -> &Book {
        &self.0.book
    }

    /// 読み取れなかったフィールド（応手、評価値、深さ、出現回数）の数。
    pub(super) fn dropped_fields(&self) -> u64 {
        self.0.dropped_fields
    }

    pub(super) fn moves(&self, key: &BookKey) -> &[oxshogi_book::BookMove] {
        self.book().get(key).map_or(&[], |entry| &entry.moves)
    }
}

fn expand<R: BufRead + Seek>(
    mut reader: R,
    file_size: u64,
    limits: &DbLimits,
) -> Result<ExpandedBook, BookError> {
    read_yaneuraou_db(&mut reader, limits).map_err(|err| {
        DbSource {
            reader,
            file_size,
            max_line_bytes: limits.max_line_bytes,
        }
        .explain(err)
    })
}

fn log_irregularities(path: &Path, expanded: &ExpandedBook) {
    let path = path.to_string_lossy();
    if expanded.dropped_fields > 0 {
        log::warn!(
            "[book] 読めない欄を読み飛ばした path={} 欄={}",
            truncate_path(&path),
            expanded.dropped_fields
        );
    }
    if !expanded.last_line_terminated {
        log::warn!(
            "[book] 定跡ファイルが改行で終わっていない path={} 局面数={}",
            truncate_path(&path),
            expanded.book.len()
        );
    }
}
