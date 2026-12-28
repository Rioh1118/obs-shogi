import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  openProject as openProjectApi,
  listenSearchEvents,
  searchPosition as searchPositionApi,
  cancelSearch as cancelSearchApi,
} from "@/entities/search/api/tauri";
import type { SearchPositionInput } from "@/entities/search/api/contract";
import type { PositionHit, RequestId } from "@/entities/search/api/ids";

import { createChunkBuffer, type ChunkBuffer } from "@/entities/search/model/chunkBuffer";
import { PositionSearchContext } from "@/entities/search/model/context";
import { flattenHits, type HitsCache } from "@/entities/search/model/hitsCache";
import { initialState, reducer, type DropSearchAction } from "@/entities/search/model/reducer";
import type {
  PositionSearchContextType,
  SearchLaunch,
  SearchSession,
} from "@/entities/search/model/types";

const EMPTY_HITS: PositionHit[] = [];

/**
 * 索引と検索の状態を保持して、{@link usePositionSearch} に提供する。`rootDir` が変わると、検索の
 * 結果と警告を破棄して、索引を開き直す。`rootDir` が `null` の間は索引を開かない。
 */
export function PositionSearchProvider({
  rootDir,
  children,
}: {
  rootDir: string | null;
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(reducer, initialState);

  const isOpenInFlightRef = useRef(false);

  const hitsCacheRef = useRef<HitsCache>(new Map());

  const [isListenSettled, setIsListenSettled] = useState(false);

  const chunkBufferRef = useRef<ChunkBuffer | null>(null);
  chunkBufferRef.current ??= createChunkBuffer(dispatch);
  const chunkBuffer = chunkBufferRef.current;

  const dropSearch = useCallback(
    (action: DropSearchAction) => {
      let requestId: RequestId | undefined;
      switch (action.type) {
        case "open_start":
          requestId = undefined;
          break;
        case "clear_search":
          requestId = action.payload.requestId;
          break;
        default: {
          const exhaustive: never = action;
          return exhaustive;
        }
      }

      chunkBuffer.stopAccepting(requestId);
      if (requestId == null) hitsCacheRef.current.clear();
      else hitsCacheRef.current.delete(requestId);

      dispatch(action);
    },
    [chunkBuffer],
  );

  const openProject = useCallback(
    async (root: string) => {
      // TODO(#430): 前の呼び出しの完了を待っている間に `root` が変わった場合も、索引を開き直す
      if (isOpenInFlightRef.current) return;
      isOpenInFlightRef.current = true;

      dropSearch({ type: "open_start" });

      try {
        await openProjectApi(root);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // TODO(#403): `openError` を画面に表示する
        dispatch({ type: "open_error", payload: { message } });
      } finally {
        isOpenInFlightRef.current = false;
      }
    },
    [dropSearch],
  );

  const searchPosition = useCallback(
    async (input: SearchPositionInput): Promise<SearchLaunch> => {
      const myGeneration = chunkBuffer.generation();

      const out = await searchPositionApi(input);

      chunkBuffer.noteRequest(out.requestId);

      if (chunkBuffer.generation() !== myGeneration) {
        dropSearch({ type: "clear_search", payload: { requestId: out.requestId } });
        void cancelSearchApi(out.requestId).catch(() => {});
        return { status: "superseded" };
      }

      dispatch({ type: "search_requested", payload: { requestId: out.requestId } });

      return { status: "started", requestId: out.requestId };
    },
    [chunkBuffer, dropSearch],
  );

  const cancelSearch = useCallback(async (requestId: RequestId) => {
    try {
      await cancelSearchApi(requestId);
    } catch (e) {
      console.error("[SEARCH] cancelSearch failed:", e);
    }
  }, []);

  const getSessionByRequestId = useCallback(
    (requestId: RequestId | null): SearchSession | null => {
      if (requestId == null) return null;
      return state.sessions[requestId] ?? null;
    },
    [state.sessions],
  );

  const getHitsByRequestId = useCallback(
    (requestId: RequestId | null): PositionHit[] => {
      if (requestId == null) return EMPTY_HITS;
      const session = state.sessions[requestId];
      if (!session) return EMPTY_HITS;

      if (session.chunks.length === 0) return EMPTY_HITS;

      return flattenHits(hitsCacheRef.current, requestId, session.chunks);
    },
    [state.sessions],
  );

  const isSearchingRequest = useCallback(
    (requestId: RequestId | null): boolean => {
      if (requestId == null) return false;
      const s = state.sessions[requestId];
      return !!s && !s.isDone;
    },
    [state.sessions],
  );

  const resolveHitAbsPath = useCallback(
    (hit: PositionHit): string | null => state.filePathById[hit.occ.fileId] ?? null,
    [state.filePathById],
  );

  const clearWarns = useCallback(() => dispatch({ type: "clear_warns" }), []);
  const clearSearch = useCallback(
    (requestId: RequestId) => dropSearch({ type: "clear_search", payload: { requestId } }),
    [dropSearch],
  );

  const value = useMemo<PositionSearchContextType>(
    () => ({
      state,
      searchPosition,
      cancelSearch,
      getSessionByRequestId,
      getHitsByRequestId,
      isSearchingRequest,
      resolveHitAbsPath,
      clearWarns,
      clearSearch,
    }),
    [
      state,
      searchPosition,
      cancelSearch,
      getSessionByRequestId,
      getHitsByRequestId,
      isSearchingRequest,
      resolveHitAbsPath,
      clearWarns,
      clearSearch,
    ],
  );

  useEffect(() => {
    chunkBuffer.activate();
    return () => chunkBuffer.deactivate();
  }, [chunkBuffer]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    (async () => {
      try {
        const unlistenAll = await listenSearchEvents({
          onIndexState: (p) => dispatch({ type: "index_state", payload: p }),
          onIndexProgress: (p) => dispatch({ type: "index_progress", payload: p }),
          onIndexWarn: (p) => dispatch({ type: "index_warn", payload: p }),

          onSearchBegin: (p) => {
            chunkBuffer.noteRequest(p.requestId);

            if (!chunkBuffer.isAccepting(p.requestId)) return;
            dispatch({ type: "search_begin", payload: p });
          },
          onSearchChunk: chunkBuffer.enqueue,

          onSearchEnd: (p) => {
            chunkBuffer.flush();
            dispatch({ type: "search_end", payload: p });
          },
          onSearchError: (p) => {
            chunkBuffer.flush();
            dispatch({ type: "search_error", payload: p });
          },
        });
        if (cancelled) {
          unlistenAll();
          return;
        }
        unlisten = unlistenAll;
        setIsListenSettled(true);
      } catch (e) {
        console.error("[SEARCH] Failed to setup listeners:", e);
        if (cancelled) return;
        setIsListenSettled(true);
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
      unlisten = null;
    };
  }, [chunkBuffer]);

  useEffect(() => {
    if (!rootDir || !isListenSettled) return;
    void openProject(rootDir);
  }, [rootDir, isListenSettled, openProject]);

  return <PositionSearchContext.Provider value={value}>{children}</PositionSearchContext.Provider>;
}
