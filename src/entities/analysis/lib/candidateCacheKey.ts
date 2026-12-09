import type { AnalysisCandidate } from "@/entities/engine";
import type { AnalysisState } from "../model/types";
import type { CandidateCache } from "./candidateCache";

/**
 * 候補手のキャッシュの鍵の元になる3つの値。どれも画面が別のスライスから引いて渡す。
 *
 * 鍵はここで組み、`CandidateCache` に渡す。画面は鍵の形を知らない。
 */
export type CandidateCacheKeyParts = {
  /** 検討で使うエンジンのプリセットの ID。選んでいなければ null */
  engineKey: string | null;
  /** 開いている棋譜。ファイルツリーで選んでいる行の ID。無ければ null */
  fileKey: string | null;
  /** 盤の局面の手数と分岐。`KifuCursor.tesuuPointer`。無ければ null */
  positionKey: string | null;
};

/** キャッシュの鍵。棋譜か局面が定まらないときは null */
function cacheKeyOf({ engineKey, fileKey, positionKey }: CandidateCacheKeyParts): string | null {
  if (!fileKey || !positionKey) return null;
  return `${engineKey ?? "no-engine"}${fileKey}:${positionKey}`;
}

/** 停止中に出すキャッシュ。覚えていないときと、棋譜か局面が定まらないときは空 */
export function lookupCachedCandidates(
  cache: CandidateCache,
  keyParts: CandidateCacheKeyParts,
): readonly AnalysisCandidate[] {
  return cache.lookup(cacheKeyOf(keyParts));
}

/**
 * `fileKey` の棋譜をキャッシュの対象として宣言し、エンジンが盤の局面を読んだ候補手なら覚える。
 *
 * 宣言した棋譜が前と違えば、覚える前にキャッシュを全て捨てる（`CandidateCache.scopeTo`）。
 * 覚えないのは、棋譜か局面が定まらないとき、盤の局面が無いとき、候補手が空のとき、
 * エンジンが読んだ局面が盤と違うとき（`analyzedSfen` が null のときを含む）。
 * 覚えると、鍵が指す局面とは別の局面の候補手が、停止したあとその局面の結果として出る。
 *
 * TODO(#568): 突き合わせるのは局面だけ。鍵が指す棋譜とエンジンの側も突き合わせる。
 */
export function rememberCandidates(
  cache: CandidateCache,
  keyParts: CandidateCacheKeyParts,
  boardSfen: string | null,
  analysis: Pick<AnalysisState, "analyzedSfen" | "candidates">,
): void {
  cache.scopeTo(keyParts.fileKey);

  const key = cacheKeyOf(keyParts);
  if (!key) return;
  if (!boardSfen) return;
  if (analysis.candidates.length === 0) return;
  if (analysis.analyzedSfen !== boardSfen) return;

  cache.remember(key, analysis.candidates);
}
