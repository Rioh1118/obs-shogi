import { toSenteEvaluation, type AnalysisCandidate, type Evaluation } from "@/entities/engine";
import { formatPv } from "@/widgets/analysis-pane/lib/formattedPv";
import { MAX_VISIBLE_CANDIDATES } from "@/widgets/analysis-pane/lib/visibleCandidates";
import type { FormattedMove } from "@/shared/lib/shogi/moveText";

/** 候補手の一覧の1行。 */
export type CandidateRow = {
  /** エンジンが返した順位。1が最善である。 */
  rank: number;
  /** 盤に表示している局面から指す順序の読み筋。 */
  moves: readonly FormattedMove[];
  /** 先手から見た評価値。 */
  evaluation: Evaluation | null;
  /** `rank` が最小の行の場合に true である。1位の候補手がない場合も、1つの行が該当する。 */
  isBest: boolean;
  /** 定跡の指し手で、エンジンが探索していない場合に true である。 */
  fromBook: boolean;
};

/** 候補手が探索した局面。局面がない場合は、読み筋を空にする。 */
type SearchedPosition = { sfen: string | null; isBlackTurn: boolean };

function usiMovesOf(candidate: AnalysisCandidate): string[] {
  if (candidate.pv_line?.length) return candidate.pv_line;
  return candidate.first_move ? [candidate.first_move] : [];
}

/** 候補手を一覧の行に変換する。`MAX_VISIBLE_CANDIDATES` を超える候補手は含めない。 */
export function candidateRowsOf(
  candidates: readonly AnalysisCandidate[],
  { sfen, isBlackTurn }: SearchedPosition,
): CandidateRow[] {
  const shown = candidates.slice(0, MAX_VISIBLE_CANDIDATES);
  const bestRank = Math.min(...shown.map((c) => c.rank));

  return shown.map((candidate) => ({
    rank: candidate.rank,
    moves: sfen ? formatPv(sfen, usiMovesOf(candidate)) : [],
    evaluation: toSenteEvaluation(candidate.evaluation, isBlackTurn),
    isBest: candidate.rank === bestRank,
    fromBook: candidate.from_book === true,
  }));
}
