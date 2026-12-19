import type { EngineAction, EnginePhaseState, EngineState } from "@/entities/engine/model/types";

export const initialState: EngineState = {
  phase: "idle",
  engineInfo: null,
  activeRuntime: null,
  startWarnings: [],
};

/** `next` の状態へ遷移する。前の状態だけが持つ欄は持ち越さない */
function transitionTo(state: EngineState, next: EnginePhaseState): EngineState {
  const { engineInfo, activeRuntime, startWarnings } = state;
  return { ...next, engineInfo, activeRuntime, startWarnings };
}

function withoutProcess(next: EnginePhaseState): EngineState {
  return { ...next, engineInfo: null, activeRuntime: null, startWarnings: [] };
}

export function reducer(state: EngineState, action: EngineAction): EngineState {
  switch (action.type) {
    case "initialize_start":
      return transitionTo(state, { phase: "initializing" });
    case "initialize_success":
      return {
        phase: "ready",
        engineInfo: action.payload.engineInfo,
        activeRuntime: action.payload.activeRuntime,
        startWarnings: action.payload.warnings,
      };

    case "initialize_error":
      return withoutProcess({ phase: "error", error: action.payload });

    // 起動済みの状態だけで効く。他の状態に居るなら、そのプロセスはもう見ていない
    case "engine_exited":
      if (state.phase !== "ready" && state.phase !== "unresponsive") return state;
      return withoutProcess({ phase: "exited", lastOutput: action.payload });

    case "engine_unresponsive":
      // 呼び出し側が先に `応答なし` にしたときも、Rust の通知は最後の出力を持っている
      if (state.phase === "unresponsive") {
        return { ...state, lastOutput: state.lastOutput ?? action.payload.lastOutput };
      }
      if (state.phase !== "ready") return state;
      return transitionTo(state, {
        phase: "unresponsive",
        unresponsiveReason: action.payload.reason,
        lastOutput: action.payload.lastOutput,
      });

    case "engine_answered":
      if (state.phase !== "unresponsive") return state;
      return transitionTo(state, { phase: "ready" });

    case "shutdown":
      return withoutProcess({ phase: "idle" });

    default:
      return state;
  }
}
