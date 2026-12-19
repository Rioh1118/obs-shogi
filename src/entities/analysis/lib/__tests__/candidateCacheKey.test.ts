import { describe, expect, it, vi } from "vitest";

import type { AnalysisCandidate } from "@/entities/engine";
import { createCandidateCache } from "@/entities/analysis/lib/candidateCache";
import { lookupCachedCandidates } from "@/entities/analysis/lib/candidateCacheKey";
import { rememberCandidates } from "@/entities/analysis/lib/rememberCandidates";

const SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const OTHER_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
/** 保存したオプションの値を全部連ねた、長い設定の鍵 */
const ENGINE = JSON.stringify(["/e/engine", "/e/eval", null, null, [["Opt", "x".repeat(2000)]]]);
const OTHER_ENGINE = JSON.stringify(["/e/other", "/e/eval", null, null, []]);
const CANDIDATES: AnalysisCandidate[] = [{ rank: 1, pv_line: ["7g7f"] }];

/** 書き終えた後の引き方。届いた候補手は無い */
const NOTHING_UNWRITTEN = { analyzedEngineKey: null, analyzedSfen: null, candidates: [] };
const lookup = (
  cache: ReturnType<typeof createCandidateCache>,
  keyParts: { engineKey: string; sfen: string },
) => lookupCachedCandidates(cache, keyParts, NOTHING_UNWRITTEN);

const remember = (cache: ReturnType<typeof createCandidateCache>, engine: string, sfen: string) =>
  rememberCandidates(cache, {
    analyzedEngineKey: engine,
    analyzedSfen: sfen,
    candidates: CANDIDATES,
  });

describe("候補手のキャッシュの鍵", () => {
  it("覚えたエンジンと局面の組で引ける。エンジンか局面が違えば空", () => {
    const cache = createCandidateCache();
    remember(cache, ENGINE, SFEN);

    expect(lookup(cache, { engineKey: ENGINE, sfen: SFEN })).toBe(CANDIDATES);
    expect(lookup(cache, { engineKey: OTHER_ENGINE, sfen: SFEN })).toEqual([]);
    expect(lookup(cache, { engineKey: ENGINE, sfen: OTHER_SFEN })).toEqual([]);
  });

  it("まだ覚えていないエンジンを引いても、後から覚えた候補手を取り違えない", () => {
    const cache = createCandidateCache();
    lookup(cache, { engineKey: OTHER_ENGINE, sfen: SFEN });
    remember(cache, ENGINE, SFEN);
    remember(cache, OTHER_ENGINE, OTHER_SFEN);

    expect(lookup(cache, { engineKey: OTHER_ENGINE, sfen: SFEN })).toEqual([]);
    expect(lookup(cache, { engineKey: OTHER_ENGINE, sfen: OTHER_SFEN })).toBe(CANDIDATES);
  });

  it("キャッシュに渡す鍵は、設定の長さによらず局面の長さほどに収まる", () => {
    const cache = createCandidateCache();
    const spy = vi.spyOn(cache, "remember");
    remember(cache, ENGINE, SFEN);

    const [key] = spy.mock.calls[0]!;
    expect(key.length).toBeLessThan(SFEN.length + 10);
  });

  /**
   * 書くのはコミットの後なので、まだ書かれていない候補手を重ねて引く。
   * 重ねるのは書く鍵と同じ鍵だけ。別のエンジンや局面を引いても、届いた候補手は出ない
   */
  it("まだ書かれていない候補手を、書く鍵と同じ鍵のときだけ重ねて引く", () => {
    const cache = createCandidateCache();
    const unwritten = { analyzedEngineKey: ENGINE, analyzedSfen: SFEN, candidates: CANDIDATES };

    expect(lookupCachedCandidates(cache, { engineKey: ENGINE, sfen: SFEN }, unwritten)).toBe(
      CANDIDATES,
    );
    expect(
      lookupCachedCandidates(cache, { engineKey: OTHER_ENGINE, sfen: SFEN }, unwritten),
    ).toEqual([]);
    expect(
      lookupCachedCandidates(cache, { engineKey: ENGINE, sfen: OTHER_SFEN }, unwritten),
    ).toEqual([]);
  });

  it("届いた候補手が空なら、覚えている候補手を引く", () => {
    const cache = createCandidateCache();
    remember(cache, ENGINE, SFEN);

    const emptied = { analyzedEngineKey: ENGINE, analyzedSfen: SFEN, candidates: [] };
    expect(lookupCachedCandidates(cache, { engineKey: ENGINE, sfen: SFEN }, emptied)).toBe(
      CANDIDATES,
    );
  });
});
