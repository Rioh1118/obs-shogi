import type { AnalysisState, EngineStatus } from "@/entities/analysis";
import type { AnalysisCandidate } from "@/entities/engine";

type Inputs = {
  status: EngineStatus;
  analysis: Pick<AnalysisState, "isAnalyzing" | "candidates" | "analyzedSfen">;
  currentSfen: string | null;
  /** いまの局面のキャッシュを引く。**読まない分岐では呼ばない** */
  lookupCached: () => readonly AnalysisCandidate[];
};

/** 盤の局面を読んだ候補手。エンジンが別の局面を読んでいれば `null` */
export function boardPositionCandidatesOf(
  analysis: Pick<AnalysisState, "candidates" | "analyzedSfen">,
  currentSfen: string | null,
): readonly AnalysisCandidate[] | null {
  return analysis.analyzedSfen === currentSfen ? analysis.candidates : null;
}

/**
 * 表に出す候補手。見るのは2つ、局面が盤と同じか、エンジンがいま動いているか
 * （`docs/spec/features/engine-standardization.md` の「候補手の見え方」）。
 *
 * **読んでいる間は生の結果だけを出す。** 局面を切り替えている間は、新しい候補手が届くまで
 * 空にする（キャッシュを出すと、読み始めた結果と入れ替わって飛ぶ）。
 */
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

/**
 * 出している候補手が全部、定跡の手か。真なら、エンジンは読んでいない（`docs/spec/screens/analysis-pane.md`
 * の「定跡から出た候補手」）。候補手が無いときは偽
 */
export function candidatesAreFromBook(candidates: readonly AnalysisCandidate[]): boolean {
  return candidates.length > 0 && candidates.every((c) => c.from_book === true);
}

/** エンジンが動いていない間の候補手は、止まる前の結果なので薄く出す */
export function candidatesAreStale(status: EngineStatus): boolean {
  return status !== "standing-by" && status !== "analyzing" && status !== "finished";
}
