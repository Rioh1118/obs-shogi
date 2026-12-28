import type { EngineStartFailureKind } from "@/entities/engine/lib/engineFailure";
import type { EngineNotReadyReason, EnginePhase } from "@/entities/engine/model/types";

type NotReadyInputs = {
  chosen: boolean;
  presetIncomplete: boolean;
  phase: EnginePhase;
  failureKind: EngineStartFailureKind | null;
};

/**
 * エンジンを使用できない理由を返す。`chosen` が偽の場合は、`phase` に関係なく `no-engine` または
 * `failed` を返す
 */
export function notReadyReasonOf({
  chosen,
  presetIncomplete,
  phase,
  failureKind,
}: NotReadyInputs): EngineNotReadyReason {
  if (!chosen) return presetIncomplete ? "failed" : "no-engine";
  if (phase === "error" && failureKind === "cancelled") return "cancelled";
  if (phase === "error" || phase === "exited" || phase === "unresponsive") return "failed";
  return "starting";
}
