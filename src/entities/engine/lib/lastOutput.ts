import type { EnginePhaseState } from "../model/types";

/** エンジンが最後に出した行。出していない状態では `null` */
export function lastOutputOf(state: EnginePhaseState): string | null {
  switch (state.phase) {
    case "error":
      return state.error.lastOutput;
    case "exited":
    case "unresponsive":
      return state.lastOutput;
    default:
      return null;
  }
}
