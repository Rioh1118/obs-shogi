import type { EnginePhaseState } from "@/entities/engine/model/types";

/** エンジンが最後に出した行。持つのは起動の失敗・終了・応答なしの状態だけで、ほかは `null` */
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
