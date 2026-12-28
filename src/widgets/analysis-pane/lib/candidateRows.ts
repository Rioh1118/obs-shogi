import type { AnalysisCandidate, Evaluation } from "@/entities/engine";
import type { FormattedMove } from "@/shared/lib/shogi/moveText";
import { MULTIPV_MAX } from "@/entities/engine-presets";

export const MAX_VISIBLE_CANDIDATES = MULTIPV_MAX;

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

/**
 * 候補手を一覧の行に変換する。
 *
 * 3つの配列は、同じ添字が同じ候補手を示す。`senteMoves` に要素がない場合は空の読み筋、
 * `senteEvaluations` に要素がない場合は `null` にする。`MAX_VISIBLE_CANDIDATES` を超える候補手は含めない。
 */
export function buildCandidateRows(
  raw: readonly AnalysisCandidate[],
  senteMoves: readonly (readonly FormattedMove[])[],
  senteEvaluations: readonly (Evaluation | null)[],
): CandidateRow[] {
  if (raw.length === 0) return [];

  const bestRank = Math.min(...raw.map((c) => c.rank));

  return raw.slice(0, MAX_VISIBLE_CANDIDATES).map((candidate, at) => ({
    rank: candidate.rank,
    moves: senteMoves[at] ?? [],
    evaluation: senteEvaluations[at] ?? null,
    isBest: candidate.rank === bestRank,
    fromBook: candidate.from_book === true,
  }));
}
