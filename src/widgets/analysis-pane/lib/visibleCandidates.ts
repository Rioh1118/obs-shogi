import type { AnalysisState, EngineStatus } from "@/entities/analysis";
import type { AnalysisCandidate } from "@/entities/engine";
import { MULTIPV_MAX } from "@/entities/engine-presets";

/** 表示する候補手の数の上限。プリセットで指定できる数の上限と同じである。 */
export const MAX_VISIBLE_CANDIDATES = MULTIPV_MAX;

type Inputs = {
  status: EngineStatus;
  analysis: Pick<AnalysisState, "isAnalyzing" | "candidates" | "analyzedSfen">;
  currentSfen: string | null;
  lookupCached: () => readonly AnalysisCandidate[];
};

/** 盤に表示している局面を探索した候補手を返す。エンジンが別の局面を探索した場合は `null` を返す。 */
export function boardPositionCandidatesOf(
  analysis: Pick<AnalysisState, "candidates" | "analyzedSfen">,
  currentSfen: string | null,
): readonly AnalysisCandidate[] | null {
  return analysis.analyzedSfen === currentSfen ? analysis.candidates : null;
}

export function visibleCandidatesOf({
  status,
  analysis,
  currentSfen,
  lookupCached,
}: Inputs): readonly AnalysisCandidate[] {
  const onBoard = boardPositionCandidatesOf(analysis, currentSfen);
  if (status === "analyzing" || status === "finished") return onBoard ?? [];
  return analysis.isAnalyzing && onBoard !== null ? onBoard : lookupCached();
}

/** 全部の候補手が定跡の指し手の場合に true を返す。候補手がない場合は false を返す。 */
export function candidatesAreFromBook(candidates: readonly AnalysisCandidate[]): boolean {
  return candidates.length > 0 && candidates.every((c) => c.from_book === true);
}

/** 表示する候補手が、エンジンが停止する前の結果である状態の場合に true を返す。 */
export function candidatesAreStale(status: EngineStatus): boolean {
  return status !== "standing-by" && status !== "analyzing" && status !== "finished";
}
