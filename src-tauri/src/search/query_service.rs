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
use crate::search::position::sfen_position::position_key_from_sfen;
use crate::search::store::index_store::IndexStore;
use crate::search::store::snapshot::IndexState as StoreIndexState;
use crate::search::types::{
    SearchBeginPayload, SearchChunkPayload, SearchEndPayload, SearchErrorPayload,
    SearchPositionInput, SearchPositionOutput, EVT_SEARCH_BEGIN, EVT_SEARCH_CHUNK, EVT_SEARCH_END,
    EVT_SEARCH_ERROR,
};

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

    pub async fn set_app_handle(&self, handle: AppHandle) {
        *self.app_handle.write().await = Some(handle);
    }

    /// Tauri コマンド: 検索を spawn し、request_id を即座に return する。
    /// invoke はブロックしない。結果はイベントで届く。
    pub async fn start_search(
        self: Arc<Self>,
        input: SearchPositionInput,
    ) -> Result<SearchPositionOutput, ScreenMessage> {
        let handle = self.app_handle.read().await.clone();
        let Some(handle) = handle else {
            // **内部の語彙を出さない。** この `Err` は画面へそのまま出る
            // （`PositionSearchHitList` が「検索に失敗しました: …」として描く）。
            // 起動直後に撃つと本当に踏む——`lib.rs` は宛先の設定を `spawn` の中でやる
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

    /// 進行中の検索をキャンセル。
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
                // 検索本体は CPU bound なので spawn_blocking に逃がす。
                // ここを await ポイントにすることで、最初の chunk が出るまでの間も
                // Tokio runtime が他タスク (cancel, watcher, 他検索) を進められる。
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
                                // いま埋まる `JoinError` は `search_occurrences_by_key` の
                                // panic か取り消しで、どちらも入力由来の値を持たない。
                                // それでも通すのは、載せる型が刈った値しか受けないから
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
                        // `cursor_lite` が `None` を返すのは索引が壊れているときだけ。
                        // ここで `root()` にすり替えるので、**そのヒットは
                        // 「そのファイルの0手目」として利用者の一覧に並ぶ** ——
                        // 検索の当たりに見えて、押しても違う局面が出る。
                        // 壊れた blob をここへ届かせないのは
                        // `cache/format.rs` の `decode_all` の検査。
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

                    // chunk 間に await ポイントを入れる。
                    // これが無いと連続 emit が同一 Tokio tick に閉じ、IPC / React batching
                    // の都合でフロントには 1 フレームに合流して届く。yield_now で
                    // runtime に制御を返し、実時間ストリーミングを成立させる。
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
                        // **綴りが読めなかった失敗はこのマッチアームを通る。**
                        // `SfenParseError` は組む側でバリアントごとに有界にしてあるが、
                        // それは型の doc が守っている約束であって、このマッチアームの約束ではない。
                        // 素通しにすると、バリアントが1つ増えた日に破れる
                        message: for_screen(&e),
                    },
                );
            }
        }

        self.cancellations.lock().remove(&request_id);
    }
}
