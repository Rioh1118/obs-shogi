import { useCallback, useEffect, useRef, useState } from "react";

import { usePositionSearch } from "@/entities/search";

const CHUNK_SIZE = 300;

/** 検索の開始の状態。`started` の後の状態は、`PositionSearchProvider` のセッションが保持する */
type Launch =
  | { status: "idle" }
  | { status: "launching" }
  | { status: "started"; requestId: number }
  | { status: "failed"; error: string };

/**
 * マウントしている間、`queryKey` の局面を検索して、届いたヒットと検索の状態を返す。
 *
 * `queryKey` は、検索する局面の SFEN である。別の局面に変わると、実行中の検索を取り消して、検索し直す。
 * `null` に変わった場合は、前の局面の検索と結果を保持する。
 * `isStale` は、検索を開始した時点で、索引の準備が完了していなかったことを示す。
 */
export function useSearchSession(queryKey: string | null) {
  const {
    searchPosition,
    cancelSearch,
    getSessionByRequestId,
    getHitsByRequestId,
    isSearchingRequest,
    clearSearch,
  } = usePositionSearch();

  const [launch, setLaunch] = useState<Launch>({ status: "idle" });
  const [relaunchNonce, setRelaunchNonce] = useState(0);

  const [launchedKey, setLaunchedKey] = useState(queryKey);
  if (queryKey !== null && queryKey !== launchedKey) {
    setLaunchedKey(queryKey);
    setLaunch({ status: "launching" });
  }

  const searchedKeyRef = useRef<string | null>(null);
  const inFlightRidRef = useRef<number | null>(null);
  const launchSeqRef = useRef(0);

  const withdraw = useCallback(
    (requestId: number) => {
      void cancelSearch(requestId);
      clearSearch(requestId);
    },
    [cancelSearch, clearSearch],
  );

  const discardSearch = useCallback(() => {
    launchSeqRef.current += 1;
    searchedKeyRef.current = null;

    const requestId = inFlightRidRef.current;
    inFlightRidRef.current = null;
    if (requestId !== null) withdraw(requestId);
  }, [withdraw]);

  useEffect(() => {
    if (!queryKey || searchedKeyRef.current === queryKey) return;

    discardSearch();
    searchedKeyRef.current = queryKey;
    setLaunch({ status: "launching" });

    const seq = launchSeqRef.current;
    const isDiscarded = () => launchSeqRef.current !== seq;

    void (async () => {
      try {
        const result = await searchPosition({ sfen: queryKey, chunkSize: CHUNK_SIZE });

        if (isDiscarded()) {
          if (result.status === "started") withdraw(result.requestId);
          return;
        }
        if (result.status === "superseded") {
          searchedKeyRef.current = null;
          setRelaunchNonce((n) => n + 1);
          return;
        }
        inFlightRidRef.current = result.requestId;
        setLaunch({ status: "started", requestId: result.requestId });
      } catch (e) {
        console.error("[position-search] search failed:", e);
        if (isDiscarded()) return;
        setLaunch({ status: "failed", error: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, [queryKey, relaunchNonce, searchPosition, discardSearch, withdraw]);

  useEffect(() => discardSearch, [discardSearch]);

  const retry = () => {
    searchedKeyRef.current = null;
    setRelaunchNonce((n) => n + 1);
  };

  const requestId = launch.status === "started" ? launch.requestId : null;
  const session = getSessionByRequestId(requestId);
  const isSearching = launch.status === "launching" || isSearchingRequest(requestId);

  return {
    hits: getHitsByRequestId(requestId),
    isSearching,
    isDone: !!session?.isDone && !isSearching,
    error: launch.status === "failed" ? launch.error : (session?.error ?? null),
    isStale: !!session?.stale,
    /** 同じ局面を、もう一度検索する */
    retry,
  };
}
