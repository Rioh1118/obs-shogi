import { toSenteEvaluation, type AnalysisCandidate } from "@/entities/engine";
import { Color } from "shogi.js";

/** 候補手の評価値を先手から見た値にする。他の欄はそのまま */
export function convertCandidateToSenteView(
  candidate: AnalysisCandidate,
  currentTurn: Color,
): AnalysisCandidate {
  return {
    ...candidate,
    evaluation: toSenteEvaluation(candidate.evaluation ?? null, currentTurn === Color.Black),
  };
}
