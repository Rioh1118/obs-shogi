import type { FileId, RequestId } from "@/entities/search/api/ids";
import type {
  IndexStatePayload,
  IndexWarnPayload,
  PositionHit,
  SearchPositionInput,
} from "@/shared/api/wire.gen";

export type IndexUiState = IndexStatePayload & {
  doneFiles: number;
  currentPath: string | null;
};

/**
 * 1回の検索の状態。`hits` は、届いた順のヒットである。`stale` は、検索の開始の時点で索引が
 * 最新ではなかったことを表す。
 */
export type SearchSession = {
  requestId: RequestId;
  stale: boolean;
  isDone: boolean;
  error: string | null;
  hits: PositionHit[];
};

/**
 * 検索の開始の結果。`superseded` は、番号を待っている間に索引を開き直したので、検索を
 * 取り消したことを表す。結果は届かない。
 */
type SearchLaunch = { status: "started"; requestId: RequestId } | { status: "superseded" };

export type SearchState = {
  index: IndexUiState;
  warns: IndexWarnPayload[];
  filePathById: Record<FileId, string>;
  openError: string | null;
  sessions: Record<RequestId, SearchSession>;
};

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
