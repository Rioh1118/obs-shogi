import { useCallback, useEffect, useRef, useState } from "react";

import { usePositionSearch, type PositionHit } from "@/entities/search";

type SearchSessionOptions = {
  /** 検索する局面の SFEN。変わると、実行中の検索を取り消して、検索し直す */
  queryKey: string | null;
  isOpen: boolean;
  /** 前の検索の結果を破棄した時点で呼び出す。参照が変わらない関数を渡す */
  onReset: () => void;
};

/**
 * `isOpen` の間、`queryKey` の局面を検索して、届いたヒットと検索の状態を返す。
 *
 * `isStale` は、検索を開始した時点で、索引の準備が完了していなかったことを示す。
 */
export function useSearchSession({ queryKey, isOpen, onReset }: SearchSessionOptions) {
  const {
    searchPosition,
    cancelSearch,
    getSessionByRequestId,
    getHitsByRequestId,
    isSearchingRequest,
    clearSearch,
  } = usePositionSearch();

  const [requestId, setRequestId] = useState<number | null>(null);
  const [relaunchNonce, setRelaunchNonce] = useState(0);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [isLaunching, setIsLaunching] = useState(false);

  const lastQueryKeyRef = useRef<string | null>(null);

  const inFlightRidRef = useRef<number | null>(null);

  const launchSeqRef = useRef(0);

  const discardSearch = useCallback(() => {
    launchSeqRef.current += 1;

    lastQueryKeyRef.current = null;

    const rid = inFlightRidRef.current;
    if (rid == null) return;

    inFlightRidRef.current = null;
    void cancelSearch(rid);
    clearSearch(rid);
  }, [cancelSearch, clearSearch]);

  useEffect(() => {
    if (!isOpen) {
      discardSearch();
      setRequestId(null);
      setLaunchError(null);
      setIsLaunching(false);
      onReset();
      return;
    }

    if (!queryKey) return;
    if (lastQueryKeyRef.current === queryKey) return;

    discardSearch();

    lastQueryKeyRef.current = queryKey;
    setRequestId(null);
    setLaunchError(null);
    setIsLaunching(true);
    onReset();

    const myLaunch = launchSeqRef.current;

    void (async () => {
      try {
        const launch = await searchPosition({
          sfen: queryKey,
          consistency: "BestEffort",
          chunkSize: 300,
        });

        if (launchSeqRef.current !== myLaunch) {
          if (launch.status === "started") {
            void cancelSearch(launch.requestId);
            clearSearch(launch.requestId);
          }
          return;
        }

        if (launch.status === "superseded") {
          lastQueryKeyRef.current = null;
          setRelaunchNonce((n) => n + 1);
          return;
        }

        inFlightRidRef.current = launch.requestId;
        setRequestId(launch.requestId);
        setIsLaunching(false);
      } catch (e) {
        console.error("[PositionSearchModal] search failed:", e);

        if (launchSeqRef.current !== myLaunch) return;
        setLaunchError(e instanceof Error ? e.message : String(e));
        setIsLaunching(false);
      }
    })();
  }, [
    isOpen,
    queryKey,
    relaunchNonce,
    searchPosition,
    cancelSearch,
    clearSearch,
    discardSearch,
    onReset,
  ]);

  useEffect(() => {
    return () => discardSearch();
  }, [discardSearch]);

  const session = getSessionByRequestId(requestId);
  const hits: PositionHit[] = getHitsByRequestId(requestId);

  const isSearching = isLaunching || isSearchingRequest(requestId);

  return {
    hits,
    isSearching,
    isDone: !!session?.isDone && !isSearching,
    error: launchError ?? session?.error ?? null,
    isStale: !!session?.stale,
  };
}
