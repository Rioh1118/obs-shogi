import type { AnalysisCandidate } from "@/entities/engine";
import type { AnalysisState } from "../model/types";
import type { CandidateCache } from "./candidateCache";

/**
 * 候補手のキャッシュの鍵の元になる2つの値。
 *
 * 候補手はエンジンの起動の設定と局面だけで決まる（局面は SFEN だけを送り、指し手の履歴を送らない。
 * `setPositionFromSfen`）。棋譜と手数は鍵に入れない。どちらも、改名・ツリーの選択・分岐の入れ替えで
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

/**
 * 停止中に出すキャッシュ。`keyParts` には盤の局面と、選んでいるエンジンの設定を渡す。
 * 覚えていないときと、エンジンか局面が定まらないときは空
 */
export function lookupCachedCandidates(
  cache: CandidateCache,
  keyParts: CandidateCacheKeyParts,
): readonly AnalysisCandidate[] {
  return cache.lookup(cacheKeyOf(keyParts));
}

/**
 * いまの候補手を、それを出したエンジン（`analyzedBy`）と読んだ局面（`analyzedSfen`）の鍵に覚える。
 *
 * 盤の局面も選んでいるエンジンも見ない。盤やプリセットの選択が先に動いても、候補手は出した物の鍵にしか
 * 入らない。候補手が空のとき、エンジンか局面が定まらないときは覚えない。
 */
export function rememberCandidates(
  cache: CandidateCache,
  analysis: Pick<AnalysisState, "analyzedSfen" | "analyzedBy" | "candidates">,
): void {
  if (analysis.candidates.length === 0) return;
  const key = cacheKeyOf({ engineKey: analysis.analyzedBy, sfen: analysis.analyzedSfen });
  if (!key) return;

  cache.remember(key, analysis.candidates);
}
