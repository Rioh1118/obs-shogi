import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import type { AnalysisCandidate, EngineRuntimeConfig } from "@/entities/engine";
import {
  asMateStartFailureKind,
  setupMateEventListeners,
  startMateSearch,
  stopMateSearch,
} from "@/entities/mate-search/api/tauri";
import type { MateConclusion, MateSearchFinished, MateSearchUpdate } from "@/shared/api/wire.gen";
import type { MateSessionId } from "@/entities/mate-search/api/tauri";
import { MateSearchContext } from "@/entities/mate-search/model/context";
import { initialState, isRunning, mateSearchReducer } from "@/entities/mate-search/model/reducer";
import type { MateOutcome, MateSearchContextType } from "@/entities/mate-search/model/types";

/**
 * `MateSearchProvider` のプロパティ。
 *
 * - `currentSfen`: 盤の局面。`null` は局面がないことを表す
 * - `presetChosen`: 詰み探索のプリセットを設定で選択しているか
 * - `engine`: 詰み探索に使用するエンジンの設定。`null` は、プリセットの選択がないか、プリセットに
 *   エンジンの設定がないことを表す
 * - `limitMs`: 上限時間。`null` は上限がないことを表す
 * - `analysisBusy`: `true` の場合は、詰み探索を開始する前に `stopAnalysis` を呼び出す
 * - `stopAnalysis`: 検討を中断する。失敗した場合は、詰み探索を開始しない
 */
type Props = {
  children: ReactNode;
  currentSfen: string | null;
  presetChosen: boolean;
  engine: EngineRuntimeConfig | null;
  limitMs: number | null;
  analysisBusy: boolean;
  stopAnalysis: () => Promise<void>;
};

function losesEngine({ kind }: MateConclusion): boolean {
  return kind === "engineExited" || kind === "stopUnanswered";
}

const UPDATE_INTERVAL_MS = 100;

/**
 * 詰み探索の状態を保持して、{@link useMateSearch} に提供する。`currentSfen` が探索の局面と異なる
 * 値になった場合と、アンマウントした場合は、探索を中止する。
 */
export function MateSearchProvider({
  children,
  currentSfen,
  presetChosen,
  engine,
  limitMs,
  analysisBusy,
  stopAnalysis,
}: Props) {
  const [state, dispatch] = useReducer(mateSearchReducer, initialState);

  const stateRef = useRef(state);
  stateRef.current = state;

  const seqRef = useRef(0);
  const sessionRef = useRef<MateSessionId | null>(null);
  const earlyRef = useRef(new Map<MateSessionId, MateSearchUpdate | MateSearchFinished>());
  const awaitingRef = useRef(false);
  const cancelledSeqRef = useRef(-1);
  const warmRef = useRef<string | null>(null);

  const startsInFlightRef = useRef(0);

  const stopsRef = useRef<Promise<unknown>>(Promise.resolve());
  const stop = useCallback((): Promise<void> => {
    const stopped = stopMateSearch();
    stopsRef.current = Promise.all([stopsRef.current, stopped.catch(() => {})]);
    return stopped;
  }, []);
  const stopAndLog = useCallback(() => {
    stop().catch((e: unknown) => console.error("[MATE] could not stop the mate search", e));
  }, [stop]);

  const listeningRef = useRef<Promise<boolean>>(Promise.resolve(true));

  const pendingRef = useRef<{ sessionId: MateSessionId; candidates: AnalysisCandidate[] } | null>(
    null,
  );
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dropPending = useCallback(() => {
    pendingRef.current = null;
    if (flushTimerRef.current !== null) clearTimeout(flushTimerRef.current);
    flushTimerRef.current = null;
  }, []);

  const receiveUpdate = useCallback(({ sessionId, result }: MateSearchUpdate) => {
    pendingRef.current = { sessionId, candidates: result.candidates };
    flushTimerRef.current ??= setTimeout(() => {
      flushTimerRef.current = null;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) dispatch({ type: "update", ...pending });
    }, UPDATE_INTERVAL_MS);
  }, []);

  const receiveFinished = useCallback(
    ({ sessionId, result, conclusion }: MateSearchFinished) => {
      sessionRef.current = null;
      dropPending();
      dispatch({
        type: "finish",
        sessionId,
        candidates: result.candidates,
        outcome: conclusion,
        now: Date.now(),
      });
    },
    [dropPending],
  );

  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    let unlisten: (() => void) | null = null;

    const listening = setupMateEventListeners({
      onUpdate: (update) => {
        if (update.sessionId === sessionRef.current) receiveUpdate(update);
        else if (awaitingRef.current) earlyRef.current.set(update.sessionId, update);
      },
      onFinished: (finished) => {
        if (losesEngine(finished.conclusion)) warmRef.current = null;

        if (finished.sessionId === sessionRef.current) receiveFinished(finished);
        else if (awaitingRef.current) earlyRef.current.set(finished.sessionId, finished);
      },
      onEngineEnded: () => {
        warmRef.current = null;
      },
    });
    listeningRef.current = listening.then(
      (fn) => {
        if (alive) unlisten = fn;
        else fn();
        return true;
      },
      (e: unknown) => {
        console.error("[MATE] could not listen to the mate search", e);
        return false;
      },
    );

    return () => {
      alive = false;
      unlisten?.();
    };
  }, [receiveUpdate, receiveFinished]);

  useEffect(() => {
    const stopLeftover = () => {
      if (isTauri()) stopAndLog();
    };
    stopLeftover();
    return () => {
      seqRef.current += 1;
      dropPending();
      stopLeftover();
    };
  }, [dropPending, stopAndLog]);

  const dismiss = useCallback(() => {
    const alive = startsInFlightRef.current > 0 || sessionRef.current !== null;

    seqRef.current += 1;
    sessionRef.current = null;
    awaitingRef.current = false;
    earlyRef.current.clear();
    dropPending();
    dispatch({ type: "close" });
    if (alive) stopAndLog();
  }, [dropPending, stopAndLog]);

  useEffect(() => {
    if (state.phase !== "closed" && state.sfen !== currentSfen) dismiss();
  }, [state, currentSfen, dismiss]);

  const start = useCallback(async () => {
    if (!engine || !currentSfen) return;
    const sfen = currentSfen;
    const seq = ++seqRef.current;
    const superseded = () => seqRef.current !== seq;

    if (analysisBusy) {
      dispatch({ type: "prepare", sfen });
      try {
        await stopAnalysis();
      } catch (e) {
        console.error("[MATE] could not stop the analysis first", e);
        if (!superseded()) dispatch({ type: "close" });
        return;
      }
      if (superseded()) return;
    }

    const engineKey = JSON.stringify(engine);
    const warm = warmRef.current === engineKey;
    dispatch({ type: "begin", sfen, warm, now: Date.now() });
    sessionRef.current = null;
    awaitingRef.current = true;
    earlyRef.current.clear();

    const fail = (outcome: MateOutcome) => {
      awaitingRef.current = false;
      dispatch({ type: "fail", outcome });
    };

    await stopsRef.current;
    const listening = await listeningRef.current;
    if (superseded()) return;
    if (cancelledSeqRef.current === seq) return fail({ kind: "cancelled" });
    if (!listening) return fail({ kind: "refused" });

    if (!warm) warmRef.current = null;
    startsInFlightRef.current += 1;
    let sessionId: MateSessionId;
    try {
      sessionId = await startMateSearch({ engine, position: sfen, limitMs });
    } catch (e) {
      const kind = asMateStartFailureKind(e);
      console.warn("[MATE] start refused", e);
      if (kind === "engineFailed" || kind === "refused") warmRef.current = null;
      if (superseded()) return;

      if (kind === "engineFailed") return fail({ kind: "startFailed" });
      if (kind === "refused") return fail({ kind: "refused" });
      if (kind === "superseded" && cancelledSeqRef.current === seq) {
        return fail({ kind: "cancelled" });
      }
      awaitingRef.current = false;
      dispatch({ type: "close" });
      return;
    } finally {
      startsInFlightRef.current -= 1;
    }

    if (superseded()) {
      if (!awaitingRef.current && sessionRef.current === null) stopAndLog();
      return;
    }

    awaitingRef.current = false;
    warmRef.current = engineKey;
    sessionRef.current = sessionId;
    dispatch({ type: "accept", sessionId, now: Date.now() });

    const early = earlyRef.current.get(sessionId);
    earlyRef.current.clear();
    if (early && "conclusion" in early) {
      if (losesEngine(early.conclusion)) warmRef.current = null;
      receiveFinished(early);
      return;
    }
    if (early) receiveUpdate(early);
    if (cancelledSeqRef.current === seq) stopAndLog();
  }, [
    engine,
    currentSfen,
    limitMs,
    analysisBusy,
    stopAnalysis,
    stopAndLog,
    receiveFinished,
    receiveUpdate,
  ]);

  const cancel = useCallback(async () => {
    const current = stateRef.current;
    if (current.phase === "preparing") {
      dismiss();
      return;
    }
    if (current.phase !== "starting" && current.phase !== "searching") return;
    if (current.stopping) return;

    const seq = seqRef.current;
    cancelledSeqRef.current = seq;
    dispatch({ type: "begin_stop" });
    try {
      await stop();
    } catch (e) {
      console.error("[MATE] could not stop the mate search", e);
    }
    if (seqRef.current === seq) dispatch({ type: "end_stop" });
  }, [dismiss, stop]);

  const toggle = useCallback(
    () => (isRunning(stateRef.current) ? cancel() : start()),
    [cancel, start],
  );

  const ownsTable =
    state.phase !== "closed" && state.phase !== "preparing" && state.sfen === currentSfen;

  const availability = engine ? "ready" : presetChosen ? "incomplete" : "unset";

  const value = useMemo<MateSearchContextType>(
    () => ({ state, ownsTable, availability, toggle, dismiss }),
    [state, ownsTable, availability, toggle, dismiss],
  );

  return <MateSearchContext.Provider value={value}>{children}</MateSearchContext.Provider>;
}
