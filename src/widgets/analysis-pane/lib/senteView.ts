import { Color } from "@/shared/lib/shogi/values";
import { toSenteEvaluation, type AnalysisCandidate } from "@/entities/engine";

/** 評価値を先手から見た値に変換した候補手を返す。`currentTurn` は探索した局面の手番である。 */
export function convertCandidateToSenteView(
  candidate: AnalysisCandidate,
  currentTurn: Color,
): AnalysisCandidate {
  return {
    ...candidate,
    evaluation: toSenteEvaluation(candidate.evaluation ?? null, currentTurn === Color.Black),
  };
}
