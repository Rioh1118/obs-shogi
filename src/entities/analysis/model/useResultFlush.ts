import { useCallback, useRef, type Dispatch, type RefObject } from "react";
import type { AnalysisResult } from "@/entities/engine";
import type { AnalysisAction } from "@/entities/analysis/model/types";
import { waits } from "@/entities/analysis/model/waits";

type ResultFlush = {
  receive: (result: AnalysisResult) => void;
  dropPending: () => void;
  discardShown: () => void;
  schedule: () => void;
};

export function useResultFlush(
  dispatch: Dispatch<AnalysisAction>,
  analyzing: RefObject<boolean>,
  holdsSession: () => boolean,
): ResultFlush {
  const latestRef = useRef<AnalysisResult | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commitLatest = useCallback(() => {
    if (!analyzing.current) return;

    if (!holdsSession()) return;

    const r = latestRef.current;
    if (!r) return;

    dispatch({ type: "update_result", payload: r });
  }, [dispatch, analyzing, holdsSession]);

  const schedule = useCallback(() => {
    if (timerRef.current != null) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      commitLatest();
    }, waits().resultFlushMs);
  }, [commitLatest]);

  const dropPending = useCallback(() => {
    clearTimer();
    latestRef.current = null;
  }, [clearTimer]);

  const apiRef = useRef<ResultFlush | null>(null);

  if (apiRef.current) return apiRef.current;

  apiRef.current = {
    receive: (result) => {
      latestRef.current = result;
      schedule();
    },
    dropPending,
    discardShown: () => {
      dropPending();
      dispatch({ type: "clear_results" });
    },
    schedule,
  };

  return apiRef.current;
}
