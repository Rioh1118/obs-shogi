import { isTauri } from "@tauri-apps/api/core";
import { reducer, initialState } from "@/entities/engine/model/reducer";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  EngineContextType,
  EngineReadiness,
  EngineRuntimeConfig,
} from "@/entities/engine/model/types";
import { equalRuntime } from "@/entities/engine/lib/equalRuntime";
import { engineInitializer } from "@/entities/engine/api/initializer";
import { setupEngineEventListeners } from "@/entities/engine/api/events";
import { asStartFailure } from "@/entities/engine/lib/engineFailure";
import { lifecycleStepOf } from "@/entities/engine/lib/lifecycleStep";
import { notReadyReasonOf } from "@/entities/engine/lib/notReadyReason";
import { nextRequestNumber } from "@/entities/engine/api/requestNumber";
import { EngineContext } from "@/entities/engine/model/context";
import { useSlowStart } from "@/entities/engine/model/useSlowStart";

type Props = {
  children: ReactNode;
  desiredRuntime: EngineRuntimeConfig | null;
  presetIncomplete?: boolean;
};

function issueRequest(lastRequestRef: RefObject<number>): number {
  const request = nextRequestNumber();
  lastRequestRef.current = request;
  return request;
}

/**
 * 検討のエンジンの状態と操作を `useEngine` に提供する。`desiredRuntime` が変わると、エンジンを
 * 起動、再起動、または停止する。`null` は、エンジンを使用しないことを示す。`presetIncomplete` は、
 * 選択しているプリセットにエンジンがないことを示す。
 */
export function EngineProvider({ children, desiredRuntime, presetIncomplete = false }: Props) {
  const [state, dispatch] = useReducer(reducer, initialState);

  const slowStart = useSlowStart(state.phase === "initializing");

  const lastRequestRef = useRef(0);
  const lastTriedRuntimeRef = useRef<EngineRuntimeConfig | null>(null);
  const exitedRequestRef = useRef<{ request: number; lastOutput: string | null } | null>(null);

  const isReady =
    state.phase === "ready" &&
    !!state.engineInfo &&
    !!desiredRuntime &&
    !!state.activeRuntime &&
    equalRuntime(desiredRuntime, state.activeRuntime);

  const notReadyReason = notReadyReasonOf({
    chosen: !!desiredRuntime,
    presetIncomplete,
    phase: state.phase,
    failureKind: state.phase === "error" ? state.error.kind : null,
  });

  const readiness: EngineReadiness = useMemo(
    () => (isReady ? { isReady: true, notReadyReason: null } : { isReady: false, notReadyReason }),
    [isReady, notReadyReason],
  );

  const initialize = useCallback(async (): Promise<void> => {
    if (!desiredRuntime) return;

    const request = issueRequest(lastRequestRef);

    const snapshot = structuredClone(desiredRuntime);
    lastTriedRuntimeRef.current = snapshot;
    dispatch({ type: "initialize_start" });

    try {
      const outcome = await engineInitializer.initialize(desiredRuntime, request);
      if (lastRequestRef.current !== request) return;

      dispatch({
        type: "initialize_success",
        payload: {
          engineInfo: outcome.info,
          activeRuntime: snapshot,
          warnings: outcome.warnings,
        },
      });
      if (exitedRequestRef.current?.request === request) {
        dispatch({ type: "engine_exited", payload: exitedRequestRef.current.lastOutput });
      }
    } catch (e) {
      if (lastRequestRef.current !== request) return;
      dispatch({ type: "initialize_error", payload: asStartFailure(e) });
    }
  }, [desiredRuntime]);

  const shutdown = useCallback(async (): Promise<void> => {
    const request = issueRequest(lastRequestRef);
    try {
      await engineInitializer.shutdown(request);
    } finally {
      if (lastRequestRef.current === request) dispatch({ type: "shutdown" });
    }
  }, []);

  const cancelStart = useCallback((): void => {
    const request = issueRequest(lastRequestRef);
    dispatch({
      type: "initialize_error",
      payload: {
        kind: "cancelled",
        message: "the user stopped the engine start",
        lastOutput: null,
        evalType: null,
      },
    });
    engineInitializer.shutdown(request).catch((e: unknown) => {
      console.error("[engine] 起動を中止する停止に失敗した", e);
    });
  }, []);

  const restart = useCallback(async (): Promise<void> => {
    await shutdown();
    await initialize();
  }, [shutdown, initialize]);

  const reportUnreachable = useCallback(() => {
    dispatch({
      type: "engine_unresponsive",
      payload: { reason: "unwritable", lastOutput: null },
    });
  }, []);

  useEffect(() => {
    if (!isTauri()) return;

    let alive = true;
    let unlisten: (() => void) | null = null;
    const current = (request: number) => request === lastRequestRef.current;
    setupEngineEventListeners({
      onExited: (request, lastOutput) => {
        if (!current(request)) return;
        exitedRequestRef.current = { request, lastOutput };
        dispatch({ type: "engine_exited", payload: lastOutput });
      },
      onUnresponsive: (request, reason, lastOutput) => {
        if (current(request)) {
          dispatch({ type: "engine_unresponsive", payload: { reason, lastOutput } });
        }
      },
      onAnswered: (request) => {
        if (current(request)) dispatch({ type: "engine_answered" });
      },
    })
      .then((stop) => {
        if (alive) unlisten = stop;
        else stop();
      })
      .catch((e: unknown) => {
        console.error("[engine] プロセスの通知を購読できなかった", e);
      });

    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const step = lifecycleStepOf({
      desiredRuntime,
      phase: state.phase,
      activeRuntime: state.activeRuntime,
      lastTriedRuntime: lastTriedRuntimeRef.current,
    });
    if (step === "start") initialize().catch(() => {});
    if (step === "restart") restart().catch(() => {});
    if (step === "shutdown") shutdown().catch(() => {});
  }, [desiredRuntime, state.phase, state.activeRuntime, initialize, shutdown, restart]);

  const value = useMemo<EngineContextType>(
    () => ({
      state,
      ...readiness,
      initialize,
      cancelStart,
      slowStart,
      presetIncomplete,
      reportUnreachable,
    }),
    [state, readiness, initialize, cancelStart, slowStart, presetIncomplete, reportUnreachable],
  );

  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
