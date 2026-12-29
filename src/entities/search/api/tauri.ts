import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type { RequestId } from "@/entities/search/api/ids";
import { subscribeAll } from "@/shared/api/event/subscribeAll";
import {
  EVT_INDEX_PROGRESS,
  EVT_INDEX_STATE,
  EVT_INDEX_WARN,
  EVT_SEARCH_BEGIN,
  EVT_SEARCH_CHUNK,
  EVT_SEARCH_END,
  EVT_SEARCH_ERROR,
  type CancelSearchInput,
  type IndexProgressPayload,
  type IndexStatePayload,
  type IndexWarnPayload,
  type OpenProjectInput,
  type OpenProjectOutput,
  type SearchBeginPayload,
  type SearchChunkPayload,
  type SearchEndPayload,
  type SearchErrorPayload,
  type SearchPositionInput,
  type SearchPositionOutput,
} from "@/shared/api/wire.gen";

/**
 * `rootDir` の棋譜の索引を開く。保存した索引の復元か、全件の構築を開始する。進捗と状態は、イベントで届く。
 * 実行中の検索は中断しない。
 */
export function openProject(rootDir: string): Promise<OpenProjectOutput> {
  const input: OpenProjectInput = { rootDir };
  return invoke<OpenProjectOutput>("open_project", { input });
}

/**
 * 局面検索を開始して、検索の番号を返す。検索の完了を待たない。結果は {@link listenSearchEvents} の
 * イベントで届く。
 */
export function searchPosition(input: SearchPositionInput): Promise<SearchPositionOutput> {
  return invoke<SearchPositionOutput>("search_position", { input });
}

/** 検索を取り消す。検索が完了している場合も成功する */
export function cancelSearch(requestId: RequestId): Promise<void> {
  const input: CancelSearchInput = { requestId };
  return invoke<void>("cancel_search", { input });
}

export type SearchEventHandlers = {
  onIndexState: (p: IndexStatePayload) => void;
  onIndexProgress: (p: IndexProgressPayload) => void;
  onIndexWarn: (p: IndexWarnPayload) => void;

  onSearchBegin: (p: SearchBeginPayload) => void;
  onSearchChunk: (p: SearchChunkPayload) => void;
  onSearchEnd: (p: SearchEndPayload) => void;
  onSearchError: (p: SearchErrorPayload) => void;
};

/**
 * 索引と検索のイベントをリッスンして、解除する関数を返す。一部のイベントの登録に失敗した場合は、成功した
 * 登録を解除してから失敗する。
 */
export function listenSearchEvents(handlers: SearchEventHandlers): Promise<() => void> {
  const on =
    <T>(name: string, handle: (payload: T) => void) =>
    () =>
      listen<T>(name, (event) => handle(event.payload));

  return subscribeAll([
    on(EVT_INDEX_STATE, handlers.onIndexState),
    on(EVT_INDEX_PROGRESS, handlers.onIndexProgress),
    on(EVT_INDEX_WARN, handlers.onIndexWarn),
    on(EVT_SEARCH_BEGIN, handlers.onSearchBegin),
    on(EVT_SEARCH_CHUNK, handlers.onSearchChunk),
    on(EVT_SEARCH_END, handlers.onSearchEnd),
    on(EVT_SEARCH_ERROR, handlers.onSearchError),
  ]);
}
