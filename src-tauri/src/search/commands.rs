//! 局面検索の Tauri コマンド。

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::search::message::ScreenMessage;
use crate::search::state::SearchState;
use crate::search::types::{
    CancelSearchInput, OpenProjectInput, OpenProjectOutput, SearchPositionInput,
    SearchPositionOutput,
};

/// 局面の検索を開始して、検索の識別子を返す。検索の完了を待たない。
///
/// 結果は `EVT_SEARCH_BEGIN`、`EVT_SEARCH_CHUNK`、`EVT_SEARCH_END`、`EVT_SEARCH_ERROR` のイベントで発行する。
/// 局面の文字列を読み取れない場合は、エラーを返さないで `EVT_SEARCH_ERROR` を発行する。
#[tauri::command]
pub async fn search_position(
    app: AppHandle,
    state: State<'_, SearchState>,
    input: SearchPositionInput,
) -> Result<SearchPositionOutput, ScreenMessage> {
    let request_id = state.searches.start(Arc::new(app), input);
    Ok(SearchPositionOutput { request_id })
}

/// 検索を中止する。`input.request_id` の検索が完了している場合と、存在しない場合は、何も実行しない。
#[tauri::command]
pub async fn cancel_search(
    state: State<'_, SearchState>,
    input: CancelSearchInput,
) -> Result<(), ScreenMessage> {
    state.searches.cancel(input.request_id);
    Ok(())
}

/// ワークスペースの監視と、索引の準備を開始して、対象の棋譜の数を返す。索引の準備の完了を待たない。
///
/// 準備の進行と完了は `EVT_INDEX_STATE` で発行する。処理の順序は `Indexer::open` に記載している。
///
/// # エラー
///
/// 全件の構築の前に、ワークスペースを走査できない場合に、画面に表示する文を返す。索引は空のままになる。
// TODO(#215): `input.root_dir` を検証しない。ワークスペースのルートを決定する前に呼び出すので、
// `validate_under_root` を使用できない。
#[tauri::command]
pub async fn open_project(
    app: AppHandle,
    state: State<'_, SearchState>,
    input: OpenProjectInput,
) -> Result<OpenProjectOutput, ScreenMessage> {
    let root = PathBuf::from(input.root_dir);
    let total_files = state.indexer.open(Arc::new(app), root).await?;
    Ok(OpenProjectOutput { total_files })
}
