import type { EnginePhaseState } from "@/entities/engine/model/types";

/**
 * エンジンが最後に出力した行を返す。起動の失敗、エンジンの終了、応答なしの状態の他では `null` を
 * 返す
 */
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
