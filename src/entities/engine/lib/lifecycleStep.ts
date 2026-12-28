import { equalRuntime } from "@/entities/engine/lib/equalRuntime";
import type { EnginePhase, EngineRuntimeConfig } from "@/entities/engine/model/types";

type LifecycleStep = "none" | "start" | "restart" | "shutdown";

type LifecycleInputs = {
  desiredRuntime: EngineRuntimeConfig | null;
  phase: EnginePhase;
  activeRuntime: EngineRuntimeConfig | null;
  lastTriedRuntime: EngineRuntimeConfig | null;
};

function matches(a: EngineRuntimeConfig, b: EngineRuntimeConfig | null): boolean {
  return b !== null && equalRuntime(a, b);
}

/**
 * エンジンの状態を `desiredRuntime` に一致させるために、次に実行する処理を返す。起動の失敗と
 * エンジンの終了の後は、`desiredRuntime` が `lastTriedRuntime` と異なる場合だけ `start` を返す
 */
export function lifecycleStepOf({
  desiredRuntime,
  phase,
  activeRuntime,
  lastTriedRuntime,
}: LifecycleInputs): LifecycleStep {
  if (!desiredRuntime) return phase === "idle" ? "none" : "shutdown";

  switch (phase) {
    case "idle":
      return "start";
    case "initializing":
    case "error":
    case "exited":
      return matches(desiredRuntime, lastTriedRuntime) ? "none" : "start";
    case "ready":
    case "unresponsive":
      return activeRuntime && !equalRuntime(desiredRuntime, activeRuntime) ? "restart" : "none";
  }
}
