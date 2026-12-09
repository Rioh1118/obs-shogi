import type { AnalysisCandidate, Evaluation } from "@/entities/engine";
import type { FormattedMove } from "@/shared/lib/shogi/moveText";
import { MULTIPV_MAX } from "@/entities/engine-presets";

/**
 * 画面に出す候補手の上限。`MULTIPV_MAX` から導く。
 *
 * 独立に決めると、プリセットが `MultiPV` を増やせる数と画面が出せる数がずれ、
 * **増やしたぶんが黙って捨てられる。**
 */
export const MAX_VISIBLE_CANDIDATES = MULTIPV_MAX;

/** 画面に出す候補手1件。評価値は先手視点に揃えてある */
export type CandidateRow = {
  /** エンジンが付けた順位。1 が最善 */
  rank: number;
  /** 読み筋。盤の局面から指していく順の手 */
  moves: readonly FormattedMove[];
  /** 先手視点の評価値（`convertCandidateToSenteView`） */
  evaluation: Evaluation | null;
  /** 最善手か（`rank` の最小値を持つ行） */
  isBest: boolean;
  /** 定跡の手で、エンジンが読んでいない（`AnalysisCandidate.from_book`） */
  fromBook: boolean;
};

/**
 * 候補手を画面の行に組む。
 *
 * 順位は `raw` から取り、読み筋と評価値は `senteMoves` と `senteEvaluations` から
 * 同じ添字で引く。**3つの並びは添字を揃えて渡すこと。**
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
