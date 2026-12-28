import { isTauri } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { runtimeKeyOf, useEngine, type AnalysisResult } from "@/entities/engine";
import {
  isAnalysisStartNoEngine,
  isAnalysisStartUnreachable,
  startAnalysis as startAnalysisCore,
  stopAnalysis as stopAnalysisCore,
  type AnalysisSessionId,
  type DiscardReleasePoint,
  type QuietReleasePoint,
} from "@/entities/analysis/api/tauri";
import { setupAnalysisEventListeners } from "@/entities/analysis/api/events";
import { createCandidateCache, type CandidateCache } from "@/entities/analysis/lib/candidateCache";
import { rememberCandidates } from "@/entities/analysis/lib/rememberCandidates";
import { AnalysisContext, AnalysisStatusContext } from "@/entities/analysis/model/context";
import { analysisReducer, initialState } from "@/entities/analysis/model/reducer";
import {
  LISTENERS_FAILED_MESSAGE,
  RESTART_FAILED_MESSAGE,
  START_REFUSED_MESSAGE,
} from "@/entities/analysis/model/refusals";
import type {
  AnalysisContextType,
  AnalysisStatusContextType,
} from "@/entities/analysis/model/types";
import { useResultFlush } from "@/entities/analysis/model/useResultFlush";
import { waits } from "@/entities/analysis/model/waits";

type Props = {
  children: ReactNode;
  currentSfen: string | null;
};

type AnalysisStartOutcome =
  "held" | "finished" | "superseded" | "engine-gone" | "no-engine" | "unreachable";

const RELEASED_SESSION_LIMIT = 32;

function createSessionLedger() {
  let held: AnalysisSessionId | null = null;
  const released = new Set<AnalysisSessionId>();

  const markReleased = (sessionId: AnalysisSessionId) => {
    released.delete(sessionId);
    released.add(sessionId);
    while (released.size > RELEASED_SESSION_LIMIT) {
      const oldest = released.values().next();
      if (oldest.done) break;
      released.delete(oldest.value);
    }
  };

  const close = (sessionId: AnalysisSessionId) => {
    if (held === sessionId) held = null;
    markReleased(sessionId);
  };

  return {
    held: () => held,
    isHeld: () => held !== null,
    accepts: (sessionId: AnalysisSessionId) =>
      !released.has(sessionId) && (held === null || held === sessionId),
    wasReleased: (sessionId: AnalysisSessionId) => released.has(sessionId),
    hold: (sessionId: AnalysisSessionId) => {
      held = sessionId;
    },
    close,
    forget: () => {
      if (held !== null) close(held);
    },
    restore: (sessionId: AnalysisSessionId) => {
      held ??= sessionId;
    },
  };
}

/**
 * 検討の状態と操作を `useAnalysis` と `useAnalysisStatus` に提供して、Rust の検討のセッションを
 * 保持する。
 *
 * 検討中に `currentSfen` が変わった場合は、新しい局面の検討を開始する。`currentSfen` が
 * `null` になった場合と、アンマウントされた場合は、検討を停止する。
 */
export function AnalysisProvider({ children, currentSfen }: Props) {
  const [state, dispatch] = useReducer(analysisReducer, initialState);

  const engine = useEngine();
  const { notReadyReason, reportUnreachable } = engine;
  const engineUp = engine.state.phase === "ready";

  const ledgerRef = useRef<ReturnType<typeof createSessionLedger> | null>(null);
  ledgerRef.current ??= createSessionLedger();
  const sessions = ledgerRef.current;

  const candidateCacheRef = useRef<CandidateCache | null>(null);
  candidateCacheRef.current ??= createCandidateCache();
  const candidateCache = candidateCacheRef.current;

  useEffect(() => {
    rememberCandidates(candidateCache, {
      analyzedSfen: state.analyzedSfen,
      analyzedEngineKey: state.analyzedEngineKey,
      candidates: state.candidates,
    });
  }, [candidateCache, state.analyzedSfen, state.analyzedEngineKey, state.candidates]);

  const unlistenRef = useRef<UnlistenFn | null>(null);

  const finishedResultRef = useRef<AnalysisResult | null>(null);

  const listenersFailedRef = useRef(false);

  const activeRuntime = engine.state.activeRuntime;
  const activeRuntimeRef = useRef(activeRuntime);
  const currentSfenRef = useRef<string | null>(currentSfen);
  const analyzingRef = useRef(state.isAnalyzing);

  const engineGenRef = useRef(0);
  const engineUpsRef = useRef(0);
  const waitingForEngineRef = useRef(false);

  const seqRef = useRef(0);
  const unmountedRef = useRef(false);
  const turnRef = useRef<Promise<unknown>>(Promise.resolve());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startInFlightRef = useRef<Promise<void> | null>(null);

  const results = useResultFlush(dispatch, analyzingRef, sessions.isHeld);

  useEffect(() => {
    currentSfenRef.current = currentSfen;
  }, [currentSfen]);

  useEffect(() => {
    analyzingRef.current = state.isAnalyzing;
  }, [state.isAnalyzing]);

  useEffect(() => {
    activeRuntimeRef.current = activeRuntime;
  }, [activeRuntime]);

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current === null) return;
    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = null;
  }, []);

  const supersededSince = useCallback(
    (seq: number) => unmountedRef.current || seqRef.current !== seq,
    [],
  );

  const supersede = useCallback(() => {
    clearDebounceTimer();
    waitingForEngineRef.current = false;
    return ++seqRef.current;
  }, [clearDebounceTimer]);

  const inTurn = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const next = turnRef.current.then(run);
    turnRef.current = next.catch(() => {});
    return next;
  }, []);

  const sweepOnUnmount = useCallback(() => {
    if (!sessions.isHeld()) return;
    sessions.forget();
    stopAnalysisCore(undefined, "unmount").catch((e: unknown) => {
      console.warn("[ANALYSIS] failed to release the engine session", { by: "unmount" }, e);
    });
  }, [sessions]);

  const sendStopQuietly = useCallback(
    async (by: QuietReleasePoint | DiscardReleasePoint, sessionId: AnalysisSessionId) => {
      const generation = engineGenRef.current;
      try {
        await stopAnalysisCore(sessionId, by);
      } catch (e) {
        console.warn("[ANALYSIS] failed to release the engine session", { by, sessionId }, e);
        if (engineGenRef.current !== generation) return;
        sessions.restore(sessionId);
        if (unmountedRef.current) sweepOnUnmount();
      }
    },
    [sessions, sweepOnUnmount],
  );

  const requestStart = useCallback(
    async (
      seq: number,
      sfen: string,
      discardBy: DiscardReleasePoint,
    ): Promise<AnalysisStartOutcome> => {
      if (supersededSince(seq)) return "superseded";

      results.discardShown();
      sessions.forget();

      const generation = engineGenRef.current;
      const ups = engineUpsRef.current;
      let sessionId: AnalysisSessionId;
      try {
        sessionId = await startAnalysisCore(sfen);
      } catch (e) {
        results.dropPending();
        if (isAnalysisStartNoEngine(e)) {
          if (engineUpsRef.current !== ups) return "engine-gone";
          if (!supersededSince(seq)) waitingForEngineRef.current = true;
          return "no-engine";
        }
        if (isAnalysisStartUnreachable(e)) {
          console.warn("[ANALYSIS] the engine could not be reached", e);
          if (engineGenRef.current === generation) reportUnreachable();
          if (!supersededSince(seq)) waitingForEngineRef.current = true;
          return "unreachable";
        }
        if (engineGenRef.current !== generation) {
          console.warn("[ANALYSIS] start refused while the engine was away", e);
          return "engine-gone";
        }
        throw e;
      }

      if (engineGenRef.current !== generation) {
        sessions.close(sessionId);
        results.dropPending();
        return "engine-gone";
      }

      if (supersededSince(seq)) {
        results.dropPending();
        if (sessions.wasReleased(sessionId)) return "superseded";
        sessions.close(sessionId);
        await sendStopQuietly(discardBy, sessionId);
        return "superseded";
      }

      const runtime = activeRuntimeRef.current;
      dispatch({
        type: "start_analysis",
        payload: { sfen, engineKey: runtime ? runtimeKeyOf(runtime) : null },
      });

      if (sessions.wasReleased(sessionId)) {
        results.dropPending();
        const finished = finishedResultRef.current;
        if (finished) dispatch({ type: "finish_analysis", payload: finished });
        return "finished";
      }

      sessions.hold(sessionId);
      results.schedule();
      return "held";
    },
    [results, sessions, reportUnreachable, sendStopQuietly, supersededSince],
  );

  const follow = useCallback(
    (sfen: string) => {
      const seq = supersede();
      inTurn(() => requestStart(seq, sfen, "late-restart")).catch((e: unknown) => {
        if (supersededSince(seq)) return;
        console.error("[ANALYSIS] restart failed", e);
        dispatch({ type: "set_error", payload: RESTART_FAILED_MESSAGE });
        dispatch({ type: "stop_analysis" });
      });
    },
    [inTurn, supersede, supersededSince, requestStart],
  );

  useEffect(() => {
    unmountedRef.current = false;

    return () => {
      unmountedRef.current = true;
      clearDebounceTimer();
      sweepOnUnmount();
    };
  }, [clearDebounceTimer, sweepOnUnmount]);

  useEffect(() => {
    let alive = true;

    const safeUnlisten = () => {
      const fn = unlistenRef.current;
      unlistenRef.current = null;
      if (!fn) return;
      try {
        fn();
      } catch (e) {
        console.debug("[ANALYSIS] unlisten failed (ignored)", e);
      }
    };

    const setup = async () => {
      safeUnlisten();

      if (!isTauri()) return;

      try {
        const unlisten = await setupAnalysisEventListeners({
          onUpdate: (sessionId: AnalysisSessionId, result: AnalysisResult) => {
            if (!sessions.accepts(sessionId)) return;
            results.receive(result);
          },
          onComplete: (sessionId: AnalysisSessionId, result: AnalysisResult) => {
            if (!sessions.accepts(sessionId)) return;

            sessions.close(sessionId);

            finishedResultRef.current = result;
            results.dropPending();
            dispatch({ type: "finish_analysis", payload: result });
          },
        });

        if (!alive) {
          unlisten();
          return;
        }
        unlistenRef.current = unlisten;
        listenersFailedRef.current = false;
      } catch (e) {
        if (!alive) return;

        console.error("[ANALYSIS] Failed to setup listeners:", e);
        listenersFailedRef.current = true;
        dispatch({ type: "set_error", payload: LISTENERS_FAILED_MESSAGE });
      }
    };

    void setup();

    return () => {
      alive = false;
      results.dropPending();
      safeUnlisten();
    };
  }, [results, sessions]);

  useEffect(() => {
    if (!state.isAnalyzing || state.stopping) return;
    if (!currentSfen) return;
    if (state.analyzedSfen === currentSfen) return;
    if (waitingForEngineRef.current) return;

    clearDebounceTimer();
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      follow(currentSfen);
    }, waits().restartDebounceMs);

    return clearDebounceTimer;
  }, [
    currentSfen,
    state.isAnalyzing,
    state.stopping,
    state.analyzedSfen,
    follow,
    clearDebounceTimer,
  ]);

  const lastEngineUpRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (lastEngineUpRef.current === engineUp) return;
    lastEngineUpRef.current = engineUp;

    if (!engineUp) {
      engineGenRef.current++;
      sessions.forget();
      return;
    }

    engineUpsRef.current++;
    waitingForEngineRef.current = false;
    dispatch({ type: "engine_restored" });

    const sfen = currentSfenRef.current;
    if (analyzingRef.current && sfen) follow(sfen);
  }, [engineUp, sessions, follow]);

  useEffect(() => {
    if (notReadyReason !== "no-engine" && notReadyReason !== "cancelled") return;
    if (!state.isAnalyzing) return;

    supersede();
    dispatch({ type: "stop_analysis" });
  }, [notReadyReason, state.isAnalyzing, supersede]);

  const releaseHeldQuietly = useCallback(
    (by: QuietReleasePoint) => {
      const held = sessions.held();
      if (held === null) return;
      sessions.forget();
      void sendStopQuietly(by, held);
    },
    [sessions, sendStopQuietly],
  );

  useEffect(() => {
    if (currentSfen) return;

    supersede();

    if (!state.isAnalyzing && !sessions.isHeld()) return;

    releaseHeldQuietly("no-position");
    dispatch({ type: "stop_analysis" });
  }, [currentSfen, state.isAnalyzing, sessions, supersede, releaseHeldQuietly]);

  const failStart = useCallback((message: string, e: unknown): never => {
    dispatch({ type: "set_error", payload: message });
    throw e;
  }, []);

  const startAnalysis = useCallback(async () => {
    if (state.isAnalyzing) return;

    if (listenersFailedRef.current) {
      failStart(LISTENERS_FAILED_MESSAGE, new Error("Analysis event listeners are not registered"));
    }

    const sfen = currentSfenRef.current;
    if (!sfen) throw new Error("No position available for analysis");

    const seq = supersede();

    let taken: AnalysisStartOutcome = "superseded";
    try {
      taken = await inTurn(() => requestStart(seq, sfen, "late-start"));
    } catch (e) {
      if (supersededSince(seq)) return;
      failStart(START_REFUSED_MESSAGE, e);
    }
    if (supersededSince(seq)) return;

    if (taken === "no-engine" || taken === "unreachable" || taken === "engine-gone") {
      dispatch({ type: "hold_intent" });
    }
  }, [state.isAnalyzing, failStart, supersede, inTurn, requestStart, supersededSince]);

  const startAnalysisOnce = useCallback(async () => {
    const running = startInFlightRef.current;
    if (running) return running;

    dispatch({ type: "begin_start" });
    const started = startAnalysis().finally(() => {
      startInFlightRef.current = null;
      dispatch({ type: "end_start" });
    });
    startInFlightRef.current = started;
    return started;
  }, [startAnalysis]);

  const stopAnalysis = useCallback(async () => {
    supersede();
    dispatch({ type: "begin_stop" });

    const held = sessions.held();
    const generation = engineGenRef.current;
    try {
      if (held !== null) {
        await stopAnalysisCore(held, "stop");
        if (sessions.held() === held) sessions.forget();
      }
    } catch (e) {
      if (engineGenRef.current === generation) reportUnreachable();
      throw e;
    } finally {
      dispatch({ type: "stop_analysis" });
      results.dropPending();
    }
  }, [reportUnreachable, results, sessions, supersede]);

  const value = useMemo<AnalysisContextType>(
    () => ({
      state,
      candidateCache,
      startAnalysis: startAnalysisOnce,
      stopAnalysis,
    }),
    [state, candidateCache, startAnalysisOnce, stopAnalysis],
  );

  const { isAnalyzing, analyzedSfen, analyzedEngineKey, finished, stopping, starting, error } =
    state;
  const statusValue = useMemo<AnalysisStatusContextType>(
    () => ({
      state: { isAnalyzing, analyzedSfen, analyzedEngineKey, finished, stopping, starting, error },
      startAnalysis: startAnalysisOnce,
      stopAnalysis,
    }),
    [
      isAnalyzing,
      analyzedSfen,
      analyzedEngineKey,
      finished,
      stopping,
      starting,
      error,
      startAnalysisOnce,
      stopAnalysis,
    ],
  );

  return (
    <AnalysisStatusContext.Provider value={statusValue}>
      <AnalysisContext.Provider value={value}>{children}</AnalysisContext.Provider>
    </AnalysisStatusContext.Provider>
  );
}
