import type { FilePathEntry, PositionHit, RequestId } from "@/entities/search/api/ids";

/**
 * 索引の状態。`Empty` は索引がないこと、`Restoring` は保存した索引を復元中、`Building` は全件を
 * 構築中、`Updating` は差分を取り込み中であることを表す。
 */
export type IndexState = "Empty" | "Restoring" | "Building" | "Ready" | "Updating";

/**
 * 索引の状態のイベントの値。
 *
 * - `indexedFiles`: 索引に登録した棋譜の数。`totalFiles` との差が検索の結果に含まれない棋譜の
 *   数になるのは、`state` が `Ready` の場合だけである
 * - `scanFailed`: 最後の走査が完了しなかった。`Ready` の場合は前回の索引が残り、`Empty` の場合は
 *   索引がない。`dirtyCount` が0でも、変更がないことを表さない
 * - `partiallyUnreadable`: 走査は完了したが、読み取れない場所がある
 */
export type IndexStatePayload = {
  state: IndexState;
  dirtyCount: number;
  indexedFiles: number;
  totalFiles: number;
  scanFailed: boolean;
  partiallyUnreadable: boolean;
};

export type IndexProgressPayload = {
  currentPath: string;
  doneFiles: number;
  totalFiles: number;
};

export type IndexWarnKind = "place" | "file";

/**
 * 索引の作成で発生した警告。`kind` の `place` は場所、`file` は棋譜に対する警告である。場所が
 * 分からない場合の `path` は空の文字列になる。
 */
export type IndexWarnPayload = {
  kind: IndexWarnKind;
  path: string;
  message: string;
};

/**
 * 検索の開始のイベントの値。`stale` は、検索の開始の時点で、索引の状態が `Ready` ではないことを
 * 表す。
 */
export type SearchBeginPayload = {
  requestId: RequestId;
  stale: boolean;
};

/** 検索の結果の一部。`files` は、`chunk` のヒットが参照する棋譜のパスである */
export type SearchChunkPayload = {
  requestId: RequestId;
  chunk: PositionHit[];
  files: FilePathEntry[];
};

export type SearchEndPayload = {
  requestId: RequestId;
};

export type SearchErrorPayload = {
  requestId: RequestId;
  message: string;
};

export const EVT_INDEX_STATE = "position-index-state" as const;
export const EVT_INDEX_PROGRESS = "position-index-progress" as const;
export const EVT_INDEX_WARN = "position-index-warn" as const;

export const EVT_SEARCH_BEGIN = "position-search-begin" as const;
export const EVT_SEARCH_CHUNK = "position-search-chunk" as const;
export const EVT_SEARCH_END = "position-search-end" as const;
export const EVT_SEARCH_ERROR = "position-search-error" as const;
