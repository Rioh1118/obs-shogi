//! 開いている定跡の管理。ハンドルの割り当てと、複数のスレッドからの同時のアクセスを隠蔽する。

use std::collections::BTreeMap;
use std::sync::Arc;

use oxshogi_book::BookKey;
use parking_lot::Mutex;

use crate::book::contents::BookContents;
use crate::book::error::{BookError, BookErrorCode};
use crate::book::open::OpenedBook;
use crate::book::types::{BookHandle, BookInfo, BookMove};

/// 開いている1つの定跡。
pub(super) struct OpenBook {
    pub(super) info: BookInfo,
    pub(super) contents: BookContents,
}

impl OpenBook {
    /// `key` の局面の指し手を返す。失敗には、定跡のパスを設定する。それ以外は [`BookContents::moves`] と同じである。
    pub(super) fn moves(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
        self.contents
            .moves(key)
            .map_err(|err| err.with_path(&self.info.path))
    }
}

/// 開いている全部の定跡。同じパスを2回開いた場合は、別のハンドルを割り当てる。
pub struct BookState(Mutex<Books>);

struct Books {
    open: BTreeMap<BookHandle, Arc<OpenBook>>,
    last_handle: BookHandle,
}

impl BookState {
    pub(crate) fn new() -> Self {
        Self(Mutex::new(Books {
            open: BTreeMap::new(),
            last_handle: 0,
        }))
    }

    /// 定跡にハンドルを割り当てて登録する。ハンドルは1から開始する。ファイルにはアクセスしない。
    pub(super) fn register(&self, opened: OpenedBook) -> BookInfo {
        let mut books = self.0.lock();
        books.last_handle += 1;
        let info = BookInfo {
            handle: books.last_handle,
            path: opened.path.to_string_lossy().into_owned(),
            format: opened.format,
            position_count: Some(opened.contents.position_count()),
            dropped_fields: Some(opened.contents.dropped_fields()),
        };
        let book = Arc::new(OpenBook {
            info: info.clone(),
            contents: opened.contents,
        });
        books.open.insert(info.handle, book);
        info
    }

    /// 検索に使用する定跡を返す。
    ///
    /// 返した `Arc` を保持している間は、定跡を閉じてもメモリを解放しない。最後の `Arc` の破棄は、
    /// 展開した定跡の全体を解放する。非同期の処理では、`spawn_blocking` の中で破棄する。
    ///
    /// # エラー
    ///
    /// 開いていないハンドルの場合は `InvalidHandle` を返す。
    pub(super) fn get(&self, handle: BookHandle) -> Result<Arc<OpenBook>, BookError> {
        self.0
            .lock()
            .open
            .get(&handle)
            .cloned()
            .ok_or_else(|| closed(handle, "開き直すこと"))
    }

    /// 登録を解除して、定跡を返す。非同期の処理では、返した値を `spawn_blocking` の中で破棄する。
    ///
    /// # エラー
    ///
    /// 開いていないハンドルの場合は `InvalidHandle` を返す。閉じたハンドルをもう一度指定した場合も失敗する。
    #[must_use = "破棄すると、展開した定跡の全体を解放する。破棄するスレッドを選択すること"]
    pub(super) fn close(&self, handle: BookHandle) -> Result<Arc<OpenBook>, BookError> {
        self.0
            .lock()
            .open
            .remove(&handle)
            .ok_or_else(|| closed(handle, "既に閉じられているので操作は要らない"))
    }

    /// 開いている全部の定跡の情報を、ハンドルの昇順に返す。
    pub(super) fn list(&self) -> Vec<BookInfo> {
        let books = self.0.lock();
        books.open.values().map(|book| book.info.clone()).collect()
    }
}

fn closed(handle: BookHandle, recovery: &str) -> BookError {
    BookError::new(
        BookErrorCode::InvalidHandle,
        format!("この定跡は閉じられている（ハンドル {handle}）。{recovery}"),
    )
}

#[cfg(test)]
mod tests;
