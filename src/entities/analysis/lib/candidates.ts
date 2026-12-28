import type { AnalysisCandidate } from "@/entities/engine";

export function sortByRank(cands: AnalysisCandidate[]): AnalysisCandidate[] {
  return [...cands].sort((a, b) => a.rank - b.rank);
}

/**
 * 最善手の候補手を返す。`cands` は `rank` の昇順で渡す。`rank` が 1 の候補手がない場合は先頭を、
 * 空の場合は `null` を返す。
 */
export function pickTopCandidate(cands: AnalysisCandidate[]): AnalysisCandidate | null {
  if (cands.length === 0) return null;
  return cands.find((c) => c.rank === 1) ?? cands[0];
}
