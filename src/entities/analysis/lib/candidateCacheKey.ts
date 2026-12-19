import type { AnalysisCandidate } from "@/entities/engine";
import type { AnalysisState } from "@/entities/analysis/model/types";
import type { CandidateCache } from "@/entities/analysis/lib/candidateCache";

/**
 * 候補手のキャッシュの鍵の元になる2つの値。
 *
 * 候補手はエンジンの起動の設定と局面だけで決まる（局面は SFEN だけを送り、指し手の履歴を送らない。
 * `startAnalysis`）。棋譜と手数は鍵に入れない。どちらも、改名・ツリーの選択・分岐の入れ替えで
 * 指す局面が変わる。
 */
export type CandidateCacheKeyParts = {
  /** エンジンの起動の設定（`runtimeKeyOf`）。エンジンを選んでいなければ null */
  engineKey: string | null;
  /** 局面の SFEN。無ければ null */
  sfen: string | null;
};

/**
 * エンジンの起動の設定へ振った番号。鍵には設定の文字列でなく番号を入れる。設定の文字列は保存した
 * オプションの値を全部連ねるので、上限の局面の数だけ写すと数 MB になる。番号の数は、アプリを
 * 開いている間に使った設定の数だけ
 */
const engineNumbers = new Map<string, number>();

/** キャッシュの鍵。エンジンか局面が定まらないときは null */
function cacheKeyOf({ engineKey, sfen }: CandidateCacheKeyParts): string | null {
  if (!engineKey || !sfen) return null;
  let number = engineNumbers.get(engineKey);
  if (number === undefined) {
    number = engineNumbers.size;
    engineNumbers.set(engineKey, number);
  }
  return `${number} ${sfen}`;
}

/** 届いた候補手と、それを出したエンジン・読んだ局面 */
export type AnalyzedCandidates = Pick<
  AnalysisState,
  "analyzedSfen" | "analyzedEngineKey" | "candidates"
>;

/**
 * 停止中に出すキャッシュ。`keyParts` には盤の局面と、選んでいるエンジンの設定を渡す。
 * 覚えていないときと、エンジンか局面が定まらないときは空。
 *
 * **`analysis` の候補手を、まだ書かれていないものとして重ねて引く。** 書くのは provider のコミット後の
 * effect なので、候補手が変わった描画では書く前のキャッシュが見え、書いても描き直されない。
 * 重ねる条件は `rememberCandidates`（`lib/rememberCandidates.ts`）が書く条件と同じなので、書いた後に引いても同じ答えになる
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

/** `analysis` の候補手を覚える鍵。覚えない（候補手が空か、エンジンか局面が定まらない）ときは null */
export function rememberKeyOf(analysis: AnalyzedCandidates): string | null {
  if (analysis.candidates.length === 0) return null;
  return cacheKeyOf({ engineKey: analysis.analyzedEngineKey, sfen: analysis.analyzedSfen });
}
