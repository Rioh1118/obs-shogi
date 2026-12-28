import type { AnalysisCandidate } from "@/entities/engine";

/** 候補手を、エンジンの設定と局面のキーごとに保持するキャッシュ */
export type CandidateCache = {
  /**
   * 候補手を保持する。同じキーの候補手は上書きする。キーの数が `MAX_CACHED_POSITIONS` を超えた
   * 場合は、最後に `remember` を呼び出した時点が最も古いキーを破棄する。
   */
  remember(cacheKey: string, candidates: AnalysisCandidate[]): void;
  /** 保持している候補手を返す。キーが `null` の場合と、保持していない場合は、空の配列を返す */
  lookup(cacheKey: string | null): readonly AnalysisCandidate[];
};

export const MAX_CACHED_POSITIONS = 2000;

const EMPTY_CANDIDATES: readonly AnalysisCandidate[] = [];

export function createCandidateCache(): CandidateCache {
  const remembered = new Map<string, AnalysisCandidate[]>();

  return {
    remember(cacheKey, candidates) {
      remembered.delete(cacheKey);
      remembered.set(cacheKey, candidates);
      if (remembered.size > MAX_CACHED_POSITIONS) {
        const oldest = remembered.keys().next().value;
        if (oldest !== undefined) remembered.delete(oldest);
      }
    },

    lookup(cacheKey) {
      if (!cacheKey) return EMPTY_CANDIDATES;
      return remembered.get(cacheKey) ?? EMPTY_CANDIDATES;
    },
  };
}
