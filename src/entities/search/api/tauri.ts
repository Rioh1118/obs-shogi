import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { subscribeAll } from "@/shared/api/event/subscribeAll";

import type {
  CancelSearchInput,
  OpenProjectInput,
  OpenProjectOutput,
  SearchPositionInput,
  SearchPositionOutput,
} from "@/entities/search/api/contract";
import {
  EVT_INDEX_PROGRESS,
  EVT_INDEX_STATE,
  EVT_INDEX_WARN,
  EVT_SEARCH_BEGIN,
  EVT_SEARCH_CHUNK,
  EVT_SEARCH_END,
  EVT_SEARCH_ERROR,
  type IndexProgressPayload,
  type IndexStatePayload,
  type IndexWarnPayload,
  type SearchBeginPayload,
  type SearchChunkPayload,
  type SearchEndPayload,
  type SearchErrorPayload,
} from "@/entities/search/api/events";
import type { RequestId } from "@/entities/search/api/ids";

/**
 * `rootDir` の棋譜の索引を開く。保存した索引の復元か、全件の構築を開始する。進捗と状態は、イベントで届く。
 * 実行中の検索は中断しない。
 */
export async function openProject(rootDir: string): Promise<OpenProjectOutput> {
  const input: OpenProjectInput = { rootDir };
  return await invoke<OpenProjectOutput>("open_project", { input });
}

/**
 * 局面検索を開始して、検索の番号を返す。検索の完了を待たない。結果は {@link listenSearchEvents} の
 * イベントで届く。
 */
export async function searchPosition(input: SearchPositionInput): Promise<SearchPositionOutput> {
  return await invoke<SearchPositionOutput>("search_position", { input });
}

/** 検索を取り消す。検索が完了している場合も成功する */
export async function cancelSearch(requestId: RequestId): Promise<void> {
  const input: CancelSearchInput = { requestId };
  await invoke<void>("cancel_search", { input });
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

function subscribePayload<T>(name: string, handler: (payload: T) => void) {
  return () => listen<T>(name, (event) => handler(event.payload));
}

/**
 * 索引と検索のイベントをリッスンして、解除する関数を返す。一部のイベントの登録に失敗した場合は、成功した
 * 登録を解除してから失敗する。
 */
export function listenSearchEvents(handlers: SearchEventHandlers): Promise<() => void> {
  return subscribeAll([
    subscribePayload(EVT_INDEX_STATE, handlers.onIndexState),
    subscribePayload(EVT_INDEX_PROGRESS, handlers.onIndexProgress),
    subscribePayload(EVT_INDEX_WARN, handlers.onIndexWarn),
    subscribePayload(EVT_SEARCH_BEGIN, handlers.onSearchBegin),
    subscribePayload(EVT_SEARCH_CHUNK, handlers.onSearchChunk),
    subscribePayload(EVT_SEARCH_END, handlers.onSearchEnd),
    subscribePayload(EVT_SEARCH_ERROR, handlers.onSearchError),
  ]);
}
