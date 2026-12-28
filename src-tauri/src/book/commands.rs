//! 定跡の Tauri コマンド。スレッドの切り替えと、失敗のログの出力を隠蔽する。

use crate::book::error::{truncate_path, BookError, BookErrorCode};
use crate::book::open::{open_at, validate_book_path};
use crate::book::session::BookSession;
use crate::book::session::BookState;
use crate::book::sfen::key::to_book_key;
use crate::book::types::{
    BookHandle, BookHandleInput, BookInfo, BookMove, LookupBookMovesInput, OpenBookInput,
    WalkBookLinesInput,
};
use crate::book::walk::{walk_lines, BookLine};
use oxshogi_book::BookKey;
use std::sync::Arc;
use tauri::State;

/// 定跡を開いて、ハンドルを含む情報を返す。
///
/// 任意のフォルダのファイルを開ける。ワークスペースの中のパスかどうかは検査しない。
///
/// # エラー
///
/// パスの形式、拡張子、リンク先、ファイルの種類、対応している形式、大きさ、内容の順に検査して、
/// 最初の失敗を返す。失敗した場合は、ハンドルを割り当てない。
#[tauri::command]
pub async fn open_book(
    state: State<'_, BookState>,
    input: OpenBookInput,
) -> Result<BookInfo, BookError> {
    logged("open_book", open_book_inner(&state, input).await)
}

async fn open_book_inner(state: &BookState, input: OpenBookInput) -> Result<BookInfo, BookError> {
    let path = validate_book_path(&input.path)?;
    log::info!("[cmd] open_book path={}", truncate_path(&input.path));

    let opened = tauri::async_runtime::spawn_blocking(move || open_at(&path))
        .await
        .map_err(join_error(input.path, None))?;

    Ok(state.register(opened?))
}

/// 局面の指し手を、定跡に記載されている順に返す。局面が定跡にない場合は、空の `Vec` を返す。
///
/// # エラー
///
/// 開いていないハンドルは `InvalidHandle`、読み取れない局面は `InvalidSfen` を返す。
/// 両方に該当する場合は `InvalidHandle` を返す。定跡を読み取れない場合は `Io` または `InvalidContent` を返す。
#[tauri::command]
pub async fn lookup_book_moves(
    state: State<'_, BookState>,
    input: LookupBookMovesInput,
) -> Result<Vec<BookMove>, BookError> {
    logged("lookup_book_moves", lookup_inner(&state, input).await)
}

async fn lookup_inner(
    state: &BookState,
    input: LookupBookMovesInput,
) -> Result<Vec<BookMove>, BookError> {
    let (book, key) = resolve_lookup(state, &input)?;
    let path = book.info.path.clone();

    tauri::async_runtime::spawn_blocking(move || book.reader.lookup(&key))
        .await
        .map_err(join_error(path, Some(input.handle)))?
}

fn resolve_lookup(
    state: &BookState,
    input: &LookupBookMovesInput,
) -> Result<(Arc<BookSession>, BookKey), BookError> {
    state.info(input.handle)?;
    let key = to_book_key(&input.sfen)?;
    Ok((state.get(input.handle)?, key))
}

/// 指定した指し手ごとに、その後の手順が定跡に登録されている手数を返す。
///
/// 1つの指し手について、最大で64回検索する。画面に表示する指し手の取得には `lookup_book_moves` を使用する。
///
/// # エラー
///
/// `lookup_book_moves` と同じ種類の失敗を返す。1つの指し手を指せない場合は失敗にしないで、その指し手の結果で示す。
#[tauri::command]
pub async fn walk_book_lines(
    state: State<'_, BookState>,
    input: WalkBookLinesInput,
) -> Result<Vec<BookLine>, BookError> {
    logged("walk_book_lines", walk_inner(&state, input).await)
}

async fn walk_inner(
    state: &BookState,
    input: WalkBookLinesInput,
) -> Result<Vec<BookLine>, BookError> {
    let (book, key) = resolve_lookup(state, &input.position)?;
    let handle = input.position.handle;
    let path = book.info.path.clone();

    tauri::async_runtime::spawn_blocking(move || walk_lines(&book, &key, &input.moves))
        .await
        .map_err(join_error(path, Some(handle)))?
}

/// 開いている定跡の情報を返す。開いていないハンドルの場合は `InvalidHandle` を返す。
#[tauri::command]
pub fn get_book_info(
    state: State<'_, BookState>,
    input: BookHandleInput,
) -> Result<BookInfo, BookError> {
    logged("get_book_info", state.info(input.handle))
}

/// 開いている全部の定跡の情報を、ハンドルの昇順に返す。
///
/// WebView を作成し直すと、フロントエンドが保持していたハンドルを失う。フロントエンドは、この結果で、
/// 閉じていない定跡を取得する。
#[tauri::command]
pub fn list_books(state: State<'_, BookState>) -> Vec<BookInfo> {
    state.list()
}

/// 開いている全部の定跡を閉じて、閉じた数を返す。
#[tauri::command]
pub async fn close_all_books(state: State<'_, BookState>) -> Result<usize, BookError> {
    let sessions = state.close_all();
    let closed = sessions.len();
    log::info!("[cmd] close_all_books closed={closed}");

    drop_in_background(sessions).await;

    Ok(closed)
}

/// 定跡を閉じる。開いていないハンドルの場合と、既に閉じたハンドルの場合は `InvalidHandle` を返す。
///
/// メモリの解放に失敗した場合は、ログに出力して、成功を返す。
#[tauri::command]
pub async fn close_book(
    state: State<'_, BookState>,
    input: BookHandleInput,
) -> Result<(), BookError> {
    log::info!("[cmd] close_book handle={}", input.handle);
    logged("close_book", close_book_inner(&state, input).await)
}

async fn close_book_inner(state: &BookState, input: BookHandleInput) -> Result<(), BookError> {
    let session = state.close(input.handle)?;
    drop_in_background(session).await;
    Ok(())
}

async fn drop_in_background<T: Send + 'static>(value: T) {
    if let Err(err) = tauri::async_runtime::spawn_blocking(move || drop(value)).await {
        log::error!("[cmd] 定跡の解放が異常終了した: {err}");
    }
}

fn logged<T>(command: &str, result: Result<T, BookError>) -> Result<T, BookError> {
    if let Err(err) = &result {
        log::warn!("[cmd] {command} failed: {err}");
    }
    result
}

fn join_error(
    path: impl Into<String>,
    handle: Option<BookHandle>,
) -> impl FnOnce(tauri::Error) -> BookError {
    move |err| {
        BookError::new(
            BookErrorCode::Unknown,
            unknown_message(&err.to_string(), recovery_for(handle)),
        )
        .with_path(path)
    }
}

fn recovery_for(handle: Option<BookHandle>) -> &'static str {
    match handle {
        None => "もう一度開き直すこと",
        Some(_) => "この定跡を閉じてから開き直すこと",
    }
}

fn unknown_message(cause: &str, recovery: &str) -> String {
    format!("定跡の処理が異常終了した（{cause}）。{recovery}")
}

#[cfg(test)]
mod golden;

#[cfg(test)]
mod tests {

    fn open(state: &BookState, path: &std::path::Path) -> Result<BookInfo, BookError> {
        tauri::async_runtime::block_on(open_book_inner(
            state,
            OpenBookInput {
                path: path.to_string_lossy().into_owned(),
            },
        ))
    }

    #[test]
    fn the_entry_opens_looks_up_and_closes() {
        let dir = test_support::dir::temp_dir("book-entry-round-trip");
        let path = dir.join("a.db");
        std::fs::write(
            &path,
            "#YANEURAOU-DB2016 1.00\nsfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n7g7f none 50 32 1\n",
        )
        .expect("テスト用の定跡");

        let state = BookState::new();
        let info = open(&state, &path).expect("開けるはず");

        assert_eq!(info.position_count, Some(1));
        assert_eq!(info.dropped_fields, Some(0));
        assert_eq!(state.list().len(), 1);

        let moves = tauri::async_runtime::block_on(lookup_inner(
            &state,
            LookupBookMovesInput {
                handle: info.handle,
                sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1".to_string(),
            },
        ))
        .expect("引けるはず");
        assert_eq!(moves.len(), 1);

        tauri::async_runtime::block_on(close_book_inner(
            &state,
            BookHandleInput {
                handle: info.handle,
            },
        ))
        .expect("閉じられるはず");
        assert!(state.list().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_entry_walks_a_line_through_a_real_book() {
        let dir = test_support::dir::temp_dir("book-entry-walk");
        let path = dir.join("line.db");
        std::fs::write(
            &path,
            "#YANEURAOU-DB2016 1.00\n\
             sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n\
             7g7f none 50 32 1\n\
             sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2\n\
             3c3d none 40 32 1\n\
             sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3\n\
             8h2b+ none 60 32 1\n\
             sfen lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 4\n\
             8c8d none 30 32 1\n",
        )
        .expect("テスト用の定跡");

        let state = BookState::new();
        let info = open(&state, &path).expect("開けるはず");

        let lines = tauri::async_runtime::block_on(walk_inner(
            &state,
            WalkBookLinesInput {
                position: LookupBookMovesInput {
                    handle: info.handle,
                    sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1"
                        .to_string(),
                },
                moves: vec!["7g7f".to_string()],
            },
        ))
        .expect("辿れるはず");

        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].usi_move, "7g7f");
        assert_eq!(
            lines[0].plies, 4,
            "実物の定跡を最後まで辿れていない（持駒の付いた局面で鍵が噛み合っていない可能性）"
        );

        drop(state.close(info.handle).expect("閉じられるはず"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_failed_open_registers_nothing() {
        let dir = test_support::dir::temp_dir("book-entry-failed-open");
        let path = dir.join("broken.db");
        std::fs::write(&path, b"not a book\n").expect("テスト用のファイル");

        let state = BookState::new();
        let Err(err) = open(&state, &path) else {
            panic!("定跡でない中身なのに開けてしまった");
        };

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(state.list().is_empty(), "失敗したのにハンドルが残っている");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_recovery_depends_on_whether_a_handle_exists() {
        assert_ne!(recovery_for(None), recovery_for(Some(1)));
        assert!(recovery_for(Some(1)).contains("閉じ"));
        assert!(!recovery_for(None).contains("閉じ"));
    }

    #[test]
    fn the_unknown_message_ends_with_something_the_user_can_do() {
        for handle in [None, Some(1)] {
            let message = unknown_message("join に失敗", recovery_for(handle));

            assert!(message.ends_with("こと"), "{message}");
            assert!(message.contains("join に失敗"), "{message}");
        }
    }
    use super::*;
    use crate::book::reader::{BookReader, OpenedBook};
    use crate::book::types::BookFormat;
    use std::path::PathBuf;

    struct FakeReader;

    impl BookReader for FakeReader {
        fn lookup(&self, _key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Ok(Vec::new())
        }
    }

    fn opened(path: &str) -> OpenedBook {
        OpenedBook {
            path: PathBuf::from(path),
            format: BookFormat::YaneuraouDb,
            position_count: Some(0),
            dropped_fields: Some(0),
            reader: Box::new(FakeReader),
        }
    }

    fn lookup_input(handle: u64, sfen: &str) -> LookupBookMovesInput {
        LookupBookMovesInput {
            handle,
            sfen: sfen.to_string(),
        }
    }

    #[test]
    fn reports_a_closed_handle_before_a_broken_position() {
        let state = BookState::new();
        let info = state.register(opened("/books/a.db"));
        drop(state.close(info.handle).unwrap());

        let err = resolve_lookup(&state, &lookup_input(info.handle, "壊れた局面")).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidHandle);
    }

    #[test]
    fn a_broken_position_does_not_take_a_reference() {
        let state = BookState::new();
        let info = state.register(opened("/books/a.db"));

        let err = resolve_lookup(&state, &lookup_input(info.handle, "壊れた局面")).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidSfen);
        assert_eq!(state.get_calls(), 0);
    }
}
