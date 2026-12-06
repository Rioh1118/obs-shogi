import type { EngineAction, EngineState } from "./types";

export const initialState: EngineState = {
  phase: "idle",
  engineInfo: null,
  error: null,
  unresponsiveReason: null,
  lastOutput: null,

  activeRuntime: null,
  startWarnings: [],
};

export function reducer(state: EngineState, action: EngineAction): EngineState {
  switch (action.type) {
    case "initialize_start":
      return {
        ...state,
        phase: "initializing",
        error: null,
        unresponsiveReason: null,
        lastOutput: null,
      };
    case "initialize_success": {
      return {
        ...state,
        phase: "ready",
        engineInfo: action.payload.engineInfo,
        activeRuntime: action.payload.activeRuntime,
        startWarnings: action.payload.warnings,
        error: null,
      };
    }

    case "initialize_error":
      return {
        ...state,
        phase: "error",
        engineInfo: null,
        activeRuntime: null,
        startWarnings: [],
        error: action.payload,
        unresponsiveReason: null,
      };

    // 起動済みの状態だけで効く。他の状態に居るなら、そのプロセスはもう見ていない
    case "engine_exited":
      if (state.phase !== "ready" && state.phase !== "unresponsive") return state;
      return {
        ...state,
        phase: "exited",
        engineInfo: null,
        activeRuntime: null,
        startWarnings: [],
        unresponsiveReason: null,
        lastOutput: action.payload,
      };

    case "engine_unresponsive":
      // 呼び出し側が先に `応答なし` にしたときも、Rust の通知は最後の出力を持っている
      if (state.phase === "unresponsive") {
        return { ...state, lastOutput: state.lastOutput ?? action.payload.lastOutput };
      }
      if (state.phase !== "ready") return state;
      return {
        ...state,
        phase: "unresponsive",
        unresponsiveReason: action.payload.reason,
        lastOutput: action.payload.lastOutput,
      };

    case "engine_answered":
      if (state.phase !== "unresponsive") return state;
      return { ...state, phase: "ready", unresponsiveReason: null, lastOutput: null };

    case "shutdown": {
      return {
        ...state,
        phase: "idle",
        engineInfo: null,
        activeRuntime: null,
        startWarnings: [],
        error: null,
        unresponsiveReason: null,
        lastOutput: null,
      };
    }

    default:
      return state;
  }
}
