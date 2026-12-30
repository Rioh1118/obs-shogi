//! 索引の検索と、結果のイベントの発行。検索ごとの中止の管理と、結果を分割して発行する処理を隠蔽する。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use parking_lot::Mutex;
use tokio::task::{spawn_blocking, yield_now};
use tokio_util::sync::CancellationToken;

use crate::search::events::{EventSink, SearchEvent};
use crate::search::message::{for_screen, ScreenMessage};
use crate::search::position::position_key::position_key_from_sfen;
use crate::search::store::contents::IndexContents;
use crate::search::store::index_store::{IndexSnapshot, IndexStore};
use crate::search::types::{
    FilePathEntry, Occurrence, PositionHit, RequestId, SearchBeginPayload, SearchChunkPayload,
    SearchEndPayload, SearchErrorPayload, SearchPositionInput,
};

const MAX_CHUNK_SIZE: u32 = 10_000;

/// 1つの `IndexStore` に対する検索を実行する値。複数の検索を同時に実行できる。
#[derive(Debug)]
pub struct Searches {
    store: Arc<IndexStore>,
    next_request_id: AtomicU64,
    running: Mutex<HashMap<RequestId, CancellationToken>>,
}

/// 検索が終了した理由。
enum Ending {
    /// 結果を発行した。途中で中止した場合も含む
    Streamed,
    /// 結果を1件も発行しないで中止した
    CancelledBeforeStreaming,
}

impl Searches {
    pub fn new(store: Arc<IndexStore>) -> Self {
        Self {
            store,
            next_request_id: AtomicU64::new(1),
            running: Mutex::default(),
        }
    }

    /// 検索のタスクを開始して、検索の識別子を返す。検索の完了を待たない。
    ///
    /// 検索の対象は、タスクが開始した時点の索引である。索引の状態が `Ready` ではない場合も、待たないで検索する。
    /// 結果は、次の順序で `sink` に発行する。
    ///
    /// 1. `EVT_SEARCH_BEGIN` を1回
    /// 2. `EVT_SEARCH_CHUNK` を0回以上。1つのイベントのヒットは、`input.chunk_size` 件（1から10,000の範囲に
    ///    する）までである
    /// 3. `EVT_SEARCH_END` を1回。`cancel` で途中で終了した場合も発行する
    ///
    /// 局面の文字列を読み取れない場合と、検索の処理が異常終了した場合は、2と3の代わりに
    /// `EVT_SEARCH_ERROR` を1回発行する。検索の処理が完了する前に `cancel` を検出した場合は、2も3も
    /// 発行しない。
    pub fn start(
        self: &Arc<Self>,
        sink: Arc<dyn EventSink>,
        input: SearchPositionInput,
    ) -> RequestId {
        let request_id = self.next_request_id.fetch_add(1, Ordering::Relaxed);
        let cancel = CancellationToken::new();
        self.running.lock().insert(request_id, cancel.clone());

        let me = self.clone();
        tokio::spawn(async move {
            me.run(request_id, input, sink.as_ref(), &cancel).await;
            me.running.lock().remove(&request_id);
        });
        request_id
    }

    /// 検索を中止する。検索が完了している場合と、存在しない識別子の場合は、何も実行しない。
    pub fn cancel(&self, request_id: RequestId) {
        if let Some(token) = self.running.lock().remove(&request_id) {
            token.cancel();
        }
    }

    async fn run(
        &self,
        request_id: RequestId,
        input: SearchPositionInput,
        sink: &dyn EventSink,
        cancel: &CancellationToken,
    ) {
        let index = self.store.snapshot();
        sink.emit(SearchEvent::Begin(SearchBeginPayload {
            request_id,
            stale: !index.is_ready(),
        }));
        match stream_hits(request_id, &input, index, sink, cancel).await {
            Ok(Ending::Streamed) => sink.emit(SearchEvent::End(SearchEndPayload { request_id })),
            Ok(Ending::CancelledBeforeStreaming) => {}
            Err(message) => sink.emit(SearchEvent::Error(SearchErrorPayload {
                request_id,
                message,
            })),
        }
    }
}

async fn stream_hits(
    request_id: RequestId,
    input: &SearchPositionInput,
    index: Arc<IndexSnapshot>,
    sink: &dyn EventSink,
    cancel: &CancellationToken,
) -> Result<Ending, ScreenMessage> {
    let key = position_key_from_sfen(&input.sfen).map_err(|e| for_screen(&e))?;
    let searched = index.clone();
    let found = spawn_blocking(move || searched.contents().find(key))
        .await
        .map_err(|e| {
            for_screen(&format_args!(
                "検索の処理が途中で落ちました。もう一度検索してください（内部の理由: {e}）"
            ))
        })?;
    if cancel.is_cancelled() {
        return Ok(Ending::CancelledBeforeStreaming);
    }

    for chunk in found.chunks(input.chunk_size.clamp(1, MAX_CHUNK_SIZE) as usize) {
        if cancel.is_cancelled() {
            break;
        }
        sink.emit(SearchEvent::Chunk(chunk_payload(
            request_id,
            chunk,
            index.contents(),
        )));
        yield_now().await;
    }
    Ok(Ending::Streamed)
}

/// `found` は、`IndexContents::find` が返した順序である。同じ棋譜の出現が連続するので、パスの重複を、隣の値との比較で除く。
fn chunk_payload(
    request_id: RequestId,
    found: &[Occurrence],
    index: &IndexContents,
) -> SearchChunkPayload {
    SearchChunkPayload {
        request_id,
        chunk: found
            .iter()
            .filter_map(|occ| {
                Some(PositionHit {
                    occ: *occ,
                    cursor: index.cursor(occ)?,
                })
            })
            .collect(),
        files: found
            .chunk_by(|a, b| a.file_id == b.file_id)
            .filter_map(|of_file| {
                let file_id = of_file[0].file_id;
                Some(FilePathEntry {
                    file_id,
                    abs_path: index.files().get(file_id)?.path.to_string(),
                })
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::contents::IndexedFile;
    use crate::search::store::fixtures::file_with;
    use crate::search::store::index_store::Restart;
    use crate::search::types::IndexState;
    use serde_json::{json, Value};
    use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};

    const STARTPOS: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

    struct Channel(UnboundedSender<(&'static str, Value)>);

    impl EventSink for Channel {
        fn emit(&self, event: SearchEvent) {
            let sent = match event {
                SearchEvent::Begin(payload) => ("begin", json!(payload)),
                SearchEvent::Chunk(payload) => ("chunk", json!(payload)),
                SearchEvent::End(payload) => ("end", json!(payload)),
                SearchEvent::Error(payload) => ("error", json!(payload)),
                other => panic!("検索が発行しないイベント: {other:?}"),
            };
            let _ = self.0.send(sent);
        }
    }

    /// 開始局面が1つの棋譜に2回ずつ現れる、3つの棋譜の索引。
    fn searches(state: IndexState) -> Arc<Searches> {
        let key = position_key_from_sfen(STARTPOS).expect("初期局面");
        let store = Arc::<IndexStore>::default();
        let epoch = store.restart(Restart::Building);
        let files: Vec<IndexedFile> = (1..=3).map(|id| file_with(id, &[key, key])).collect();
        store.edit(epoch, |c| c.add(files)).expect("書けない");
        store.set_state(epoch, state).expect("書けない");
        Arc::new(Searches::new(store))
    }

    fn input(sfen: &str, chunk_size: u32) -> SearchPositionInput {
        SearchPositionInput {
            sfen: sfen.to_owned(),
            chunk_size,
        }
    }

    async fn all(
        mut events: UnboundedReceiver<(&'static str, Value)>,
    ) -> Vec<(&'static str, Value)> {
        let mut received = Vec::new();
        while let Some(event) = events.recv().await {
            received.push(event);
        }
        received
    }

    async fn run(
        searches: &Arc<Searches>,
        input: SearchPositionInput,
    ) -> Vec<(&'static str, Value)> {
        let (tx, rx) = unbounded_channel();
        searches.start(Arc::new(Channel(tx)), input);
        all(rx).await
    }

    fn names(events: &[(&'static str, Value)]) -> Vec<&'static str> {
        events.iter().map(|(name, _)| *name).collect()
    }

    #[tokio::test]
    async fn hits_are_streamed_in_chunks_with_the_path_of_each_file_once() {
        let searches = searches(IndexState::Ready);

        let events = run(&searches, input(STARTPOS, 4)).await;

        assert_eq!(names(&events), ["begin", "chunk", "chunk", "end"]);
        assert_eq!(events[0].1, json!({ "requestId": 1, "stale": false }));
        assert_eq!(events[3].1, json!({ "requestId": 1 }));
        let hit = |file: u32, node: u32| {
            json!({
                "occ": { "fileId": file, "gen": 1, "nodeId": node },
                "cursor": { "tesuu": node, "forkPointers": [] },
            })
        };
        let path = |file: u32| json!({ "fileId": file, "absPath": format!("{file}.kif") });
        assert_eq!(
            events[1].1,
            json!({
                "requestId": 1,
                "chunk": [hit(1, 0), hit(1, 1), hit(2, 0), hit(2, 1)],
                "files": [path(1), path(2)],
            })
        );
        assert_eq!(
            events[2].1,
            json!({ "requestId": 1, "chunk": [hit(3, 0), hit(3, 1)], "files": [path(3)] })
        );
        assert!(searches.running.lock().is_empty(), "完了した検索が残った");
    }

    #[tokio::test]
    async fn the_chunk_size_is_kept_in_range() {
        let searches = searches(IndexState::Ready);
        for (chunk_size, chunks) in [(0, 6), (1, 6), (u32::MAX, 1)] {
            let events = run(&searches, input(STARTPOS, chunk_size)).await;
            assert_eq!(events.len(), chunks + 2, "chunk_size={chunk_size}");
        }
    }

    #[tokio::test]
    async fn a_result_from_an_index_that_is_not_ready_is_stale() {
        for state in [IndexState::Building, IndexState::Updating] {
            let events = run(&searches(state), input(STARTPOS, 100)).await;
            assert_eq!(events[0].1["stale"], true, "{state:?}");
            assert_eq!(names(&events), ["begin", "chunk", "end"]);
        }

        let store = Arc::<IndexStore>::default();
        for restoring in [false, true] {
            if restoring {
                store.restart(Restart::Restoring);
            }
            let searches = Arc::new(Searches::new(store.clone()));
            let events = run(&searches, input(STARTPOS, 100)).await;
            assert_eq!(events[0].1["stale"], true, "空の索引の0件を最新と言った");
            assert_eq!(names(&events), ["begin", "end"]);
        }
    }

    #[tokio::test]
    async fn a_position_that_cannot_be_read_ends_in_an_error() {
        let events = run(
            &searches(IndexState::Ready),
            input("これは局面ではない", 100),
        )
        .await;
        assert_eq!(names(&events), ["begin", "error"]);
        assert_eq!(events[1].1["requestId"], 1);
        assert_ne!(events[1].1["message"], "");
    }

    #[tokio::test]
    async fn a_search_cancelled_before_the_first_chunk_says_nothing_more() {
        let searches = searches(IndexState::Ready);
        let (tx, rx) = unbounded_channel();

        let request_id = searches.start(Arc::new(Channel(tx)), input(STARTPOS, 1));
        searches.cancel(request_id);

        assert_eq!(names(&all(rx).await), ["begin"]);
        searches.cancel(request_id);
        searches.cancel(999);
    }

    #[tokio::test]
    async fn a_search_cancelled_while_streaming_still_ends() {
        let searches = searches(IndexState::Ready);
        let (tx, mut rx) = unbounded_channel();

        let request_id = searches.start(Arc::new(Channel(tx)), input(STARTPOS, 1));
        let mut received = Vec::new();
        while let Some(event) = rx.recv().await {
            if event.0 == "chunk" {
                searches.cancel(request_id);
            }
            received.push(event);
        }

        assert_eq!(names(&received), ["begin", "chunk", "end"]);
    }

    #[tokio::test]
    async fn every_search_gets_its_own_id() {
        let searches = searches(IndexState::Ready);
        for expected in 1..=3 {
            let events = run(&searches, input(STARTPOS, 100)).await;
            assert!(events.iter().all(|(_, e)| e["requestId"] == expected));
        }
    }
}
