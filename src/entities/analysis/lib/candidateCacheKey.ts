import type { AnalysisCandidate } from "@/entities/engine";
import type { AnalysisState } from "@/entities/analysis/model/types";
import type { CandidateCache } from "@/entities/analysis/lib/candidateCache";

/** キャッシュのキーを作成する値。どちらかが `null` の場合は、キーを作成しない */
export type CandidateCacheKeyParts = {
  /** エンジンの起動の設定のキー（`runtimeKeyOf` の値） */
  engineKey: string | null;
  sfen: string | null;
};

const engineNumbers = new Map<string, number>();

function cacheKeyOf({ engineKey, sfen }: CandidateCacheKeyParts): string | null {
  if (!engineKey || !sfen) return null;
  let number = engineNumbers.get(engineKey);
  if (number === undefined) {
    number = engineNumbers.size;
    engineNumbers.set(engineKey, number);
  }
  return `${number} ${sfen}`;
}

export type AnalyzedCandidates = Pick<
  AnalysisState,
  "analyzedSfen" | "analyzedEngineKey" | "candidates"
>;

/**
 * `keyParts` の候補手を返す。キーを作成できない場合と、保持していない場合は、空の配列を返す。
 *
 * `analysis` が `keyParts` と同じエンジンの設定と局面の候補手を保持している場合は、
 * `rememberCandidates` が `cache` に書き込む前でも、`analysis` の候補手を返す。
 */
export function lookupCachedCandidates(
  cache: CandidateCache,
  keyParts: CandidateCacheKeyParts,
  analysis: AnalyzedCandidates,
): readonly AnalysisCandidate[] {
  const key = cacheKeyOf(keyParts);
  if (key !== null && key === rememberKeyOf(analysis)) return analysis.candidates;
  return cache.lookup(key);
}

export function rememberKeyOf(analysis: AnalyzedCandidates): string | null {
  if (analysis.candidates.length === 0) return null;
  return cacheKeyOf({ engineKey: analysis.analyzedEngineKey, sfen: analysis.analyzedSfen });
}
