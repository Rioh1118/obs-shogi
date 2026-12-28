import type { CandidateCache } from "@/entities/analysis/lib/candidateCache";
import { rememberKeyOf, type AnalyzedCandidates } from "@/entities/analysis/lib/candidateCacheKey";

/**
 * `analysis` の候補手を、その候補手を出力したエンジンの設定と局面のキーで `cache` に保持する。
 * 候補手が空の場合と、キーを作成できない場合は、何も保持しない。
 */
export function rememberCandidates(cache: CandidateCache, analysis: AnalyzedCandidates): void {
  const key = rememberKeyOf(analysis);
  if (!key) return;

  cache.remember(key, analysis.candidates);
}
