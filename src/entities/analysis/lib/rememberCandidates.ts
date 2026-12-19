import type { CandidateCache } from "@/entities/analysis/lib/candidateCache";
import { rememberKeyOf, type AnalyzedCandidates } from "@/entities/analysis/lib/candidateCacheKey";

/**
 * いまの候補手を、それを出したエンジン（`analyzedEngineKey`）と読んだ局面（`analyzedSfen`）の鍵に覚える。
 *
 * 盤の局面も選んでいるエンジンも見ない。盤やプリセットの選択が先に動いても、候補手は出した物の鍵にしか
 * 入らない。候補手が空のとき、エンジンか局面が定まらないときは覚えない。
 */
export function rememberCandidates(cache: CandidateCache, analysis: AnalyzedCandidates): void {
  const key = rememberKeyOf(analysis);
  if (!key) return;

  cache.remember(key, analysis.candidates);
}
