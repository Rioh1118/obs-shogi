import type { SearchPositionInput } from "@/entities/search/api/contract";
import type {
  IndexProgressPayload,
  IndexState,
  IndexStatePayload,
  IndexWarnPayload,
  SearchBeginPayload,
  SearchEndPayload,
  SearchErrorPayload,
} from "@/entities/search/api/events";
import type { FileId, FilePathEntry, PositionHit, RequestId } from "@/entities/search/api/ids";

export type IndexUiState = {
  state: IndexState;
  dirtyCount: number;
  scanFailed: boolean;
  partiallyUnreadable: boolean;
  indexedFiles: number;
  totalFiles: number;
  doneFiles: number;
  currentPath: string | null;
};

/**
 * 1回の検索の状態。`chunks` は、届いた順のヒットである。`stale` は、検索の開始の時点で索引が
 * 最新ではなかったことを表す。
 */
export type SearchSession = {
  requestId: RequestId;
  stale: boolean;
  isDone: boolean;
  error: string | null;
  chunks: PositionHit[][];
};

/**
 * 検索の開始の結果。`superseded` は、番号を待っている間に索引を開き直したので、検索を
 * 取り消したことを表す。結果は届かない。
 */
export type SearchLaunch = { status: "started"; requestId: RequestId } | { status: "superseded" };

export type FilePathById = Record<FileId, string>;

export type SearchState = {
  index: IndexUiState;
  warns: IndexWarnPayload[];

  filePathById: FilePathById;

  openError: string | null;

  sessions: Record<RequestId, SearchSession>;
};

type SearchChunksInput = {
  requestId: RequestId;
  chunks: PositionHit[][];
  files: FilePathEntry[];
};

export type Action =
  | { type: "index_state"; payload: IndexStatePayload }
  | { type: "index_progress"; payload: IndexProgressPayload }
  | { type: "index_warn"; payload: IndexWarnPayload }
  | { type: "clear_warns" }
  | { type: "open_start" }
  | { type: "open_error"; payload: { message: string } }
  | { type: "search_begin"; payload: SearchBeginPayload }
  | { type: "search_chunks"; payload: SearchChunksInput }
  | { type: "search_requested"; payload: { requestId: RequestId } }
  | { type: "search_end"; payload: SearchEndPayload }
  | { type: "search_error"; payload: SearchErrorPayload }
  | { type: "clear_search"; payload: { requestId: RequestId } };

/**
 * 索引と検索の状態と操作。
 *
 * - `searchPosition`: 検索を開始する。検索の完了を待たない。開始できない場合は失敗する
 * - `cancelSearch`: 検索を取り消す。失敗しても例外を発生させない。届いた結果は `clearSearch` を
 *   呼び出すまで残る
 * - `getSessionByRequestId`: 検索の状態を返す。`null` は、番号が `null` か、検索を
 *   破棄していることを表す
 * - `getHitsByRequestId`: 届いた順のヒットを返す。新しいヒットが届くまでは同じ配列を返すので、戻り
 *   値を変更しない
 * - `isSearchingRequest`: 検索が完了していない場合に `true` を返す
 * - `resolveHitAbsPath`: ヒットの棋譜のパスを返す。パスが届いていない場合は `null` を返す
 * - `clearSearch`: 検索の結果を破棄する。その後に届いた結果も破棄する
 */
export type PositionSearchContextType = {
  state: SearchState;

  searchPosition: (input: SearchPositionInput) => Promise<SearchLaunch>;

  cancelSearch: (requestId: RequestId) => Promise<void>;

  getSessionByRequestId: (requestId: RequestId | null) => SearchSession | null;

  getHitsByRequestId: (requestId: RequestId | null) => PositionHit[];
  isSearchingRequest: (requestId: RequestId | null) => boolean;
  resolveHitAbsPath: (hit: PositionHit) => string | null;

  clearWarns: () => void;
  clearSearch: (requestId: RequestId) => void;
};
