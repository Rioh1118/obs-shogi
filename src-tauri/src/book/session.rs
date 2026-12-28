//! 開いている定跡の管理。ハンドルの割り当てと、複数のスレッドからの同時のアクセスを隠蔽する。

use crate::book::error::{BookError, BookErrorCode};
use crate::book::reader::{BookReader, OpenedBook};
use crate::book::types::{BookHandle, BookInfo};
use dashmap::DashMap;
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

/// 開いている1つの定跡。
pub(crate) struct BookSession {
    pub(crate) info: BookInfo,
    pub(crate) reader: Box<dyn BookReader>,
}

impl fmt::Debug for BookSession {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("BookSession")
            .field("info", &self.info)
            .finish_non_exhaustive()
    }
}

/// 開いている全部の定跡。同じパスを2回開いた場合は、別のハンドルを割り当てる。
pub struct BookState {
    books: DashMap<BookHandle, Arc<BookSession>>,
    next_handle: AtomicU64,
    #[cfg(test)]
    get_calls: AtomicU64,
}

impl BookState {
    pub(crate) fn new() -> Self {
        Self {
            books: DashMap::new(),
            next_handle: AtomicU64::new(0),
            #[cfg(test)]
            get_calls: AtomicU64::new(0),
        }
    }

    /// 定跡にハンドルを割り当てて登録する。ハンドルは1から開始する。ファイルにはアクセスしない。
    pub(crate) fn register(&self, opened: OpenedBook) -> BookInfo {
        let handle = self.next_handle.fetch_add(1, Ordering::Relaxed) + 1;

        let info = BookInfo {
            handle,
            path: opened.path.to_string_lossy().into_owned(),
            format: opened.format,
            position_count: opened.position_count,
            dropped_fields: opened.dropped_fields,
        };

        self.books.insert(
            handle,
            Arc::new(BookSession {
                info: info.clone(),
                reader: opened.reader,
            }),
        );

        info
    }

    /// 定跡の情報だけを返す。
    ///
    /// # エラー
    ///
    /// 開いていないハンドルの場合は `InvalidHandle` を返す。
    pub(crate) fn info(&self, handle: BookHandle) -> Result<BookInfo, BookError> {
        self.books
            .get(&handle)
            .map(|entry| entry.value().info.clone())
            .ok_or_else(|| Self::invalid_handle(handle, "開き直すこと"))
    }

    /// 検索に使用する定跡を返す。
    ///
    /// 返した `Arc` を保持している間は、定跡を閉じてもメモリを解放しない。最後の `Arc` の破棄は、
    /// 展開した定跡の全体を解放する。非同期の処理では、`spawn_blocking` の中で破棄する。
    ///
    /// # エラー
    ///
    /// 開いていないハンドルの場合は `InvalidHandle` を返す。
    pub(crate) fn get(&self, handle: BookHandle) -> Result<Arc<BookSession>, BookError> {
        #[cfg(test)]
        self.get_calls.fetch_add(1, Ordering::Relaxed);

        self.books
            .get(&handle)
            .map(|entry| Arc::clone(entry.value()))
            .ok_or_else(|| Self::invalid_handle(handle, "開き直すこと"))
    }

    /// 登録を解除して、定跡を返す。非同期の処理では、返した値を `spawn_blocking` の中で破棄する。
    ///
    /// # エラー
    ///
    /// 開いていないハンドルの場合は `InvalidHandle` を返す。閉じたハンドルをもう一度指定した場合も失敗する。
    #[must_use = "捨てた場所で reader の Drop が走る。どこで解放するかを選ぶこと"]
    pub(crate) fn close(&self, handle: BookHandle) -> Result<Arc<BookSession>, BookError> {
        self.books
            .remove(&handle)
            .map(|(_, session)| session)
            .ok_or_else(|| Self::invalid_handle(handle, "既に閉じられているので操作は要らない"))
    }

    /// 開いている全部の定跡の情報を、ハンドルの昇順に返す。
    pub(crate) fn list(&self) -> Vec<BookInfo> {
        let mut infos: Vec<BookInfo> = self
            .books
            .iter()
            .map(|entry| entry.value().info.clone())
            .collect();
        infos.sort_by_key(|info| info.handle);
        infos
    }

    /// 全部の定跡の登録を解除して返す。非同期の処理では、返した値を `spawn_blocking` の中で破棄する。
    #[must_use = "捨てた場所で reader の Drop が走る。どこで解放するかを選ぶこと"]
    pub(crate) fn close_all(&self) -> Vec<Arc<BookSession>> {
        // `DashMap::remove` は、マップの要素への参照を保持している間に呼び出すと、デッドロックになる場合がある。
        // <https://docs.rs/dashmap/6.2.1/dashmap/struct.DashMap.html#method.remove>
        let handles: Vec<BookHandle> = self.books.iter().map(|entry| *entry.key()).collect();
        handles
            .into_iter()
            .filter_map(|handle| self.books.remove(&handle).map(|(_, session)| session))
            .collect()
    }

    #[cfg(test)]
    pub(crate) fn get_calls(&self) -> u64 {
        self.get_calls.load(Ordering::Relaxed)
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.books.len()
    }

    #[cfg(test)]
    fn is_empty(&self) -> bool {
        self.books.is_empty()
    }

    fn invalid_handle(handle: BookHandle, recovery: &'static str) -> BookError {
        BookError::new(
            BookErrorCode::InvalidHandle,
            format!("この定跡は閉じられている（ハンドル {handle}）。{recovery}"),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::book::types::{BookFormat, BookMove};
    use oxshogi_book::BookKey;
    use std::path::PathBuf;
    use std::sync::atomic::AtomicUsize;

    struct FakeReader {
        alive: Arc<AtomicUsize>,
    }

    impl FakeReader {
        fn boxed(alive: &Arc<AtomicUsize>) -> Box<dyn BookReader> {
            alive.fetch_add(1, Ordering::SeqCst);
            Box::new(Self {
                alive: Arc::clone(alive),
            })
        }
    }

    impl Drop for FakeReader {
        fn drop(&mut self) {
            self.alive.fetch_sub(1, Ordering::SeqCst);
        }
    }

    impl BookReader for FakeReader {
        fn lookup(&self, _key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Ok(Vec::new())
        }
    }

    fn opened(path: &str, alive: &Arc<AtomicUsize>) -> OpenedBook {
        OpenedBook {
            path: PathBuf::from(path),
            format: BookFormat::YaneuraouDb,
            position_count: Some(3),
            dropped_fields: Some(7),
            reader: FakeReader::boxed(alive),
        }
    }

    fn state_with_one_book() -> (BookState, Arc<AtomicUsize>, BookInfo) {
        let state = BookState::new();
        let alive = Arc::new(AtomicUsize::new(0));
        let info = state.register(opened("/books/a.db", &alive));
        (state, alive, info)
    }

    #[test]
    fn register_fills_the_info_from_the_opened_book() {
        let (_state, _alive, info) = state_with_one_book();
        assert_eq!(info.path, "/books/a.db");
        assert_eq!(info.format, BookFormat::YaneuraouDb);
        assert_eq!(info.position_count, Some(3));
        assert_eq!(info.dropped_fields, Some(7));
        assert!(info.handle > 0);
    }

    #[test]
    fn handles_are_distinct_even_for_the_same_path() {
        let state = BookState::new();
        let alive = Arc::new(AtomicUsize::new(0));
        let first = state.register(opened("/books/a.db", &alive));
        let second = state.register(opened("/books/a.db", &alive));

        assert_ne!(first.handle, second.handle);
        assert_eq!(state.len(), 2);
    }

    #[test]
    fn get_returns_the_registered_book() {
        let (state, _alive, info) = state_with_one_book();
        let book = state.get(info.handle).unwrap();
        assert_eq!(book.info, info);
    }

    #[test]
    fn get_rejects_an_unknown_handle() {
        let (state, _alive, info) = state_with_one_book();
        let err = state.get(info.handle + 1).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidHandle);
    }

    #[test]
    fn close_rejects_an_already_closed_handle() {
        let (state, _alive, info) = state_with_one_book();
        drop(state.close(info.handle).unwrap());

        let err = state.close(info.handle).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidHandle);
        assert!(
            !err.message().contains("開き直す"),
            "message={}",
            err.message()
        );

        assert!(err.message().ends_with("要らない"), "{}", err.message());
    }

    #[test]
    fn reading_a_closed_handle_says_to_open_it_again() {
        let (state, _alive, info) = state_with_one_book();
        drop(state.close(info.handle).unwrap());

        for err in [
            state.get(info.handle).unwrap_err(),
            state.info(info.handle).unwrap_err(),
        ] {
            assert_eq!(err.code(), BookErrorCode::InvalidHandle);
            assert!(
                err.message().contains("開き直す"),
                "message={}",
                err.message()
            );
        }
    }

    #[test]
    fn info_returns_the_same_values_as_the_session() {
        let (state, _alive, expected) = state_with_one_book();
        assert_eq!(state.info(expected.handle).unwrap(), expected);
    }

    #[test]
    fn a_closed_handle_is_not_handed_out_again() {
        let state = BookState::new();
        let alive = Arc::new(AtomicUsize::new(0));
        let first = state.register(opened("/books/a.db", &alive));
        drop(state.close(first.handle).unwrap());

        let second = state.register(opened("/books/b.db", &alive));
        assert_ne!(first.handle, second.handle);
        assert_eq!(
            state.get(first.handle).unwrap_err().code(),
            BookErrorCode::InvalidHandle
        );
    }

    #[test]
    fn closing_every_book_drops_every_reader() {
        let state = BookState::new();
        let alive = Arc::new(AtomicUsize::new(0));

        let handles: Vec<BookHandle> = (0..32)
            .map(|i| {
                state
                    .register(opened(&format!("/books/{i}.db"), &alive))
                    .handle
            })
            .collect();

        assert_eq!(state.len(), 32);
        assert_eq!(alive.load(Ordering::SeqCst), 32);

        for handle in handles {
            drop(state.close(handle).unwrap());
        }

        assert!(state.is_empty());
        assert_eq!(alive.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn list_returns_every_open_book_in_handle_order() {
        const BOOKS: usize = 12;

        let state = BookState::new();
        let alive = Arc::new(AtomicUsize::new(0));
        let opened: Vec<BookInfo> = (0..BOOKS)
            .map(|i| state.register(opened(&format!("/books/{i}.db"), &alive)))
            .collect();

        assert_eq!(state.list(), opened);

        let first = opened[0].clone();
        drop(state.close(first.handle).unwrap());
        assert_eq!(state.list(), opened[1..].to_vec());
    }

    #[test]
    fn close_all_drops_every_reader() {
        let state = BookState::new();
        let alive = Arc::new(AtomicUsize::new(0));
        for i in 0..8 {
            state.register(opened(&format!("/books/{i}.db"), &alive));
        }

        let closed = state.close_all();

        assert_eq!(closed.len(), 8);
        assert!(state.is_empty());
        assert!(state.list().is_empty());
        assert_eq!(alive.load(Ordering::SeqCst), 8, "返した間はまだ生きている");

        drop(closed);
        assert_eq!(alive.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn close_all_on_an_empty_state_is_not_an_error() {
        let state = BookState::new();
        assert!(state.close_all().is_empty());
    }

    #[test]
    fn a_live_reference_does_not_keep_the_reader_forever() {
        let (state, alive, info) = state_with_one_book();

        let held = state.get(info.handle).unwrap();
        drop(state.close(info.handle).unwrap());
        assert_eq!(alive.load(Ordering::SeqCst), 1);

        drop(held);
        assert_eq!(alive.load(Ordering::SeqCst), 0);
    }
}
