//! 索引の検索と、結果のイベントの発行。検索ごとの中止の管理と、結果を分割して発行する処理を隠蔽する。

use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
};

use parking_lot::Mutex;
use tauri::AppHandle;

use crate::search::emit::emit;
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;

use crate::search::types::{CursorLite, FileId, PositionHit, RequestId};

use crate::search::message::{for_screen, ScreenMessage};
use crate::search::position::position_key::position_key_from_sfen;
use crate::search::store::index_store::IndexStore;
use crate::search::store::snapshot::IndexState as StoreIndexState;
use crate::search::types::{
    SearchBeginPayload, SearchChunkPayload, SearchEndPayload, SearchErrorPayload,
    SearchPositionInput, SearchPositionOutput, EVT_SEARCH_BEGIN, EVT_SEARCH_CHUNK, EVT_SEARCH_END,
    EVT_SEARCH_ERROR,
};

/// 1つの `IndexStore` に対する検索を実行する値。複数の検索を同時に実行できる。
#[derive(Debug)]
pub struct QueryService {
    store: Arc<IndexStore>,
    next_request_id: AtomicU64,
    app_handle: Arc<RwLock<Option<AppHandle>>>,
    cancellations: Arc<Mutex<HashMap<RequestId, CancellationToken>>>,
}

impl QueryService {
    pub fn new(store: Arc<IndexStore>) -> Self {
        Self {
            store,
            next_request_id: AtomicU64::new(1),
            app_handle: Arc::new(RwLock::new(None)),
            cancellations: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// 結果のイベントを発行する `AppHandle` を設定する。`start_search` より先に呼び出す。
    pub async fn set_app_handle(&self, handle: AppHandle) {
        *self.app_handle.write().await = Some(handle);
    }

    /// 検索のタスクを開始して、検索の識別子を返す。検索の完了を待たない。
    ///
    /// 検索の対象は、タスクが開始した時点の索引である。索引の状態が `Ready` ではない場合も、待たないで検索する。
    /// 結果は、次の順序でイベントを発行する。
    ///
    /// 1. `EVT_SEARCH_BEGIN` を1回
    /// 2. `EVT_SEARCH_CHUNK` を0回以上。1つのイベントのヒットは、`input.chunk_size` 件（1から10,000の範囲に
    ///    する）までである
    /// 3. `EVT_SEARCH_END` を1回。`cancel` で途中で終了した場合も発行する
    ///
    /// 局面の文字列を読み取れない場合と、検索の処理が異常終了した場合は、2と3の代わりに
    /// `EVT_SEARCH_ERROR` を1回発行する。検索の処理が完了する前に `cancel` を検出した場合は、2も3も
    /// 発行しない。
    ///
    /// # エラー
    ///
    /// `set_app_handle` を呼び出す前の場合に、画面に表示する文を返す。イベントは発行しない。
    pub async fn start_search(
        self: Arc<Self>,
        input: SearchPositionInput,
    ) -> Result<SearchPositionOutput, ScreenMessage> {
        let handle = self.app_handle.read().await.clone();
        let Some(handle) = handle else {
            return Err(for_screen(
                &"検索の準備がまだ終わっていません。少し待ってからもう一度お試しください",
            ));
        };

        let request_id = self.next_request_id.fetch_add(1, Ordering::Relaxed);
        let cancel = CancellationToken::new();
        self.cancellations.lock().insert(request_id, cancel.clone());

        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            me.run_search(request_id, input, handle, cancel).await;
        });

        Ok(SearchPositionOutput { request_id })
    }

    /// 検索を中止する。検索が完了している場合と、存在しない識別子の場合は、何も実行しない。
    pub fn cancel(&self, request_id: RequestId) {
        if let Some(token) = self.cancellations.lock().remove(&request_id) {
            token.cancel();
        }
    }

    async fn run_search(
        &self,
        request_id: RequestId,
        input: SearchPositionInput,
        handle: AppHandle,
        cancel: CancellationToken,
    ) {
        let snap = self.store.snapshot();
        let stale = snap.state != StoreIndexState::Ready;
        emit(
            &handle,
            EVT_SEARCH_BEGIN,
            SearchBeginPayload { request_id, stale },
        );

        let chunk_size = (input.chunk_size.clamp(1, 10_000)) as usize;

        match position_key_from_sfen(&input.sfen) {
            Ok(key) => {
                let snap_for_search = snap.clone();
                let occs = match tokio::task::spawn_blocking(move || {
                    snap_for_search.search_occurrences_by_key(key)
                })
                .await
                {
                    Ok(v) => v,
                    Err(e) => {
                        emit(
                            &handle,
                            EVT_SEARCH_ERROR,
                            SearchErrorPayload {
                                request_id,
                                message: for_screen(&format_args!(
                                    "検索の処理が途中で落ちました。もう一度検索してください\
                                     （内部の理由: {e}）"
                                )),
                            },
                        );
                        self.cancellations.lock().remove(&request_id);
                        return;
                    }
                };

                if cancel.is_cancelled() {
                    log::debug!("[query] rid={request_id} cancelled before stream");
                    self.cancellations.lock().remove(&request_id);
                    return;
                }

                let ft = snap.file_table.clone();
                let nts = snap.node_tables.clone();

                for chunk in occs.chunks(chunk_size) {
                    if cancel.is_cancelled() {
                        log::debug!("[query] rid={request_id} cancelled mid-stream");
                        break;
                    }

                    let mut hits: Vec<PositionHit> = Vec::with_capacity(chunk.len());
                    for occ in chunk {
                        let cursor = nts
                            .get(occ.file_id)
                            .and_then(|nt| nt.cursor_lite(occ.node_id))
                            .unwrap_or_else(CursorLite::root);
                        hits.push(PositionHit { occ: *occ, cursor });
                    }

                    let mut file_paths: HashMap<FileId, String> = HashMap::new();
                    for h in &hits {
                        let fid = h.occ.file_id;
                        if file_paths.contains_key(&fid) {
                            continue;
                        }
                        let path = ft.get_path(fid).map(|s| s.to_string()).unwrap_or_default();
                        file_paths.insert(fid, path);
                    }

                    let files = file_paths
                        .into_iter()
                        .map(|(file_id, abs_path)| super::types::FilePathEntry {
                            file_id,
                            abs_path,
                        })
                        .collect::<Vec<_>>();

                    emit(
                        &handle,
                        EVT_SEARCH_CHUNK,
                        SearchChunkPayload {
                            request_id,
                            chunk: hits,
                            files,
                        },
                    );

                    tokio::task::yield_now().await;
                }

                emit(&handle, EVT_SEARCH_END, SearchEndPayload { request_id });
            }
            Err(e) => {
                emit(
                    &handle,
                    EVT_SEARCH_ERROR,
                    SearchErrorPayload {
                        request_id,
                        message: for_screen(&e),
                    },
                );
            }
        }

        self.cancellations.lock().remove(&request_id);
    }
}
