//! 定跡の Tauri コマンド。スレッドの切り替えと、失敗のログの出力を隠蔽する。

use tauri::async_runtime::spawn_blocking;
use tauri::State;

use crate::book::error::{BookError, BookErrorCode};
use crate::book::open::{open_at, BookPath};
use crate::book::sfen::to_book_key;
use crate::book::state::{BookState, OpenBook};
use crate::book::text::truncate_path;
use crate::book::types::{
    BookHandle, BookHandleInput, BookInfo, BookLine, BookMove, LookupBookMovesInput, OpenBookInput,
    WalkBookLinesInput,
};
use crate::book::walk::walk_lines;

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
    logged("open_book", open(&state, input).await)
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
    logged("lookup_book_moves", lookup(&state, input).await)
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
    logged("walk_book_lines", walk(&state, input).await)
}

/// 開いている全部の定跡の情報を、ハンドルの昇順に返す。
///
/// WebView を作成し直すと、フロントエンドが保持していたハンドルを失う。フロントエンドは、この結果で、
/// 閉じていない定跡を取得する。
#[tauri::command]
pub fn list_books(state: State<'_, BookState>) -> Vec<BookInfo> {
    state.list()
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
    logged("close_book", close(&state, input).await)
}

async fn open(state: &BookState, input: OpenBookInput) -> Result<BookInfo, BookError> {
    let path = BookPath::new(&input.path)?;
    log::info!("[cmd] open_book path={}", truncate_path(&input.path));

    let opened = spawn_blocking(move || open_at(&path))
        .await
        .map_err(|err| crashed(&err, "もう一度開いてください。").with_path(&input.path))?;
    Ok(state.register(opened?))
}

async fn lookup(
    state: &BookState,
    LookupBookMovesInput { handle, sfen }: LookupBookMovesInput,
) -> Result<Vec<BookMove>, BookError> {
    with_book(state, handle, move |book| book.moves(&to_book_key(&sfen)?)).await
}

async fn walk(
    state: &BookState,
    WalkBookLinesInput { position, moves }: WalkBookLinesInput,
) -> Result<Vec<BookLine>, BookError> {
    with_book(state, position.handle, move |book| {
        walk_lines(book, &to_book_key(&position.sfen)?, &moves)
    })
    .await
}

async fn close(state: &BookState, input: BookHandleInput) -> Result<(), BookError> {
    let book = state.close(input.handle)?;
    if let Err(err) = spawn_blocking(move || drop(book)).await {
        log::error!("[cmd] 定跡の解放が異常終了した: {err}");
    }
    Ok(())
}

/// 開いている定跡を使用する同期の処理を、別のスレッドで実行する。定跡の参照も、そのスレッドで破棄する。
async fn with_book<T: Send + 'static>(
    state: &BookState,
    handle: BookHandle,
    job: impl FnOnce(&OpenBook) -> Result<T, BookError> + Send + 'static,
) -> Result<T, BookError> {
    let book = state.get(handle)?;
    let path = book.info.path.clone();

    spawn_blocking(move || job(&book)).await.map_err(|err| {
        crashed(&err, "この定跡を閉じてから、もう一度開いてください。").with_path(path)
    })?
}

fn crashed(cause: &tauri::Error, recovery: &str) -> BookError {
    BookError::new(
        BookErrorCode::Unknown,
        format!("定跡の処理が異常終了しました（{cause}）。{recovery}"),
    )
}

fn logged<T>(command: &str, result: Result<T, BookError>) -> Result<T, BookError> {
    if let Err(err) = &result {
        log::warn!("[cmd] {command} failed: {err}");
    }
    result
}

#[cfg(test)]
mod golden;
#[cfg(test)]
mod tests;
