import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

import {
  cancelSearch,
  listenSearchEvents,
  openProject,
  searchPosition,
} from "@/entities/search/api/tauri";
import { PositionSearchContext } from "@/entities/search/model/context";
import { initialState, NO_HITS, reducer } from "@/entities/search/model/reducer";
import { createSearchInbox, type SearchInbox } from "@/entities/search/model/searchInbox";
import type { PositionSearchContextType } from "@/entities/search/model/types";

/** 索引と検索のイベントを `inbox` に渡す。イベントの登録が成功または失敗した後に `true` を返す */
function useSearchEvents(inbox: SearchInbox): boolean {
  const [isSettled, setIsSettled] = useState(false);

  useEffect(() => {
    let isUnmounted = false;
    let unlisten: (() => void) | null = null;

    inbox.start();
    listenSearchEvents(inbox.handlers)
      .then((unlistenAll) => {
        if (isUnmounted) unlistenAll();
        else unlisten = unlistenAll;
      })
      .catch((e: unknown) => console.error("[SEARCH] Failed to setup listeners:", e))
      .finally(() => {
        if (!isUnmounted) setIsSettled(true);
      });

    return () => {
      isUnmounted = true;
      inbox.stop();
      unlisten?.();
    };
  }, [inbox]);

  return isSettled;
}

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
  const [inbox] = useState(() => createSearchInbox(dispatch));

  const isListenSettled = useSearchEvents(inbox);
  const isOpeningRef = useRef(false);

  useEffect(() => {
    // TODO(#430): 前の呼び出しの完了を待っている間に `rootDir` が変わった場合も、索引を開き直す
    if (!rootDir || !isListenSettled || isOpeningRef.current) return;
    isOpeningRef.current = true;
    inbox.dropAll();
    openProject(rootDir)
      .catch((e: unknown) => {
        const message = e instanceof Error ? e.message : String(e);
        // TODO(#403): `openError` を画面に表示する
        dispatch({ type: "open_error", payload: { message } });
      })
      .finally(() => {
        isOpeningRef.current = false;
      });
  }, [rootDir, isListenSettled, inbox]);

  const operations = useMemo(
    () =>
      ({
        searchPosition: async (input) => {
          const admit = inbox.expectRequest();
          const { requestId } = await searchPosition(input);
          if (admit(requestId)) return { status: "started", requestId };
          cancelSearch(requestId).catch(() => {});
          return { status: "superseded" };
        },
        cancelSearch: async (requestId) => {
          try {
            await cancelSearch(requestId);
          } catch (e) {
            console.error("[SEARCH] cancelSearch failed:", e);
          }
        },
        clearWarns: () => dispatch({ type: "clear_warns" }),
        clearSearch: inbox.drop,
      }) satisfies Partial<PositionSearchContextType>,
    [inbox],
  );

  const { sessions, filePathById } = state;
  const readers = useMemo(() => {
    const sessionOf: PositionSearchContextType["getSessionByRequestId"] = (requestId) =>
      requestId === null ? null : (sessions[requestId] ?? null);
    return {
      getSessionByRequestId: sessionOf,
      getHitsByRequestId: (requestId) => sessionOf(requestId)?.hits ?? NO_HITS,
      isSearchingRequest: (requestId) => sessionOf(requestId)?.isDone === false,
    } satisfies Partial<PositionSearchContextType>;
  }, [sessions]);

  const resolveHitAbsPath = useMemo<PositionSearchContextType["resolveHitAbsPath"]>(
    () => (hit) => filePathById[hit.occ.fileId] ?? null,
    [filePathById],
  );

  const value = useMemo<PositionSearchContextType>(
    () => ({ state, ...operations, ...readers, resolveHitAbsPath }),
    [state, operations, readers, resolveHitAbsPath],
  );

  return <PositionSearchContext.Provider value={value}>{children}</PositionSearchContext.Provider>;
}
