import { engineStatusOf, useAnalysisStatus, type EngineStatus } from "@/entities/analysis";
import { useEngine } from "@/entities/engine";

/** いまのエンジンの状態。操作列と候補手の表が同じ値を見るために、ここで1つに組む */
export function useEngineStatus(currentSfen: string | null): EngineStatus {
  const { state: analysis } = useAnalysisStatus();
  const { state: engine, notReadyReason } = useEngine();
  return engineStatusOf({
    phase: engine.phase,
    notReadyReason,
    failureKind: engine.phase === "error" ? engine.error.kind : null,
    analysis,
    currentSfen,
  });
}
