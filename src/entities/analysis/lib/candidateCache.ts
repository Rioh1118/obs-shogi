import type { AnalysisCandidate } from "@/entities/engine";

/**
 * 停止中に出す候補手のキャッシュ
 *
 * 解析が止まっている間、画面に出る候補手はここにしか無い（`state.candidates` を直に出すのは解析中だけ）。
 * 持ち主を解析ビューにすると、ビューを作り直したときにキャッシュが空に戻り、何も失っていないのに
 * 候補手が消える。
 *
 * ビューを作り直す引き金は全て `AnalysisProvider` より下で起きる。ビューは `pages/AppLayout.tsx` の
 * `Dock` の中に描かれ、`RuntimeProviders` がその上で `AnalysisProvider` を描く。
 *
 * provider ごとアンマウントするのは `RequireRootDir` の差し戻しで、キャッシュも消える。
 * 別のワークスペースへ移るので消えてよい。
 */
export type CandidateCache = {
  /**
   * ある鍵のキャッシュを覚える。同じ鍵なら上書きする。
   *
   * 覚えている鍵が `MAX_CACHED_POSITIONS` を超えたら、覚えたのが古い鍵から捨てる。上書きも新しく覚えたと数える。
   * 鍵の形は検査しない。組み立ては `lib/candidateCacheKey.ts` が持つ。
   */
  remember(cacheKey: string, candidates: AnalysisCandidate[]): void;
  /** キャッシュを返す。当たりが無いときと、`cacheKey` が null（エンジンか局面が定まらない）のときは空。 */
  lookup(cacheKey: string | null): readonly AnalysisCandidate[];
};

/**
 * 覚えておく鍵の数の上限。キャッシュは棋譜を替えても捨てないので、上限が無いとアプリを閉じるまで
 * 開いた局面の数だけ積まれる
 */
export const MAX_CACHED_POSITIONS = 2000;

/** 当たりが無いときに返す値。呼ぶたびに作らず、参照の同一性を保つ */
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
