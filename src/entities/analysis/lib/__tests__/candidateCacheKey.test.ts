import { describe, expect, it, vi } from "vitest";

import type { AnalysisCandidate } from "@/entities/engine";
import { createCandidateCache } from "../candidateCache";
import { lookupCachedCandidates, rememberCandidates } from "../candidateCacheKey";

const SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const OTHER_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
/** 保存したオプションの値を全部連ねた、長い設定の鍵 */
const ENGINE = JSON.stringify(["/e/engine", "/e/eval", null, null, [["Opt", "x".repeat(2000)]]]);
const OTHER_ENGINE = JSON.stringify(["/e/other", "/e/eval", null, null, []]);
const CANDIDATES: AnalysisCandidate[] = [{ rank: 1, pv_line: ["7g7f"] }];

const remember = (cache: ReturnType<typeof createCandidateCache>, engine: string, sfen: string) =>
  rememberCandidates(cache, { analyzedBy: engine, analyzedSfen: sfen, candidates: CANDIDATES });

describe("候補手のキャッシュの鍵", () => {
  it("覚えたエンジンと局面の組で引ける。エンジンか局面が違えば空", () => {
    const cache = createCandidateCache();
    remember(cache, ENGINE, SFEN);

    expect(lookupCachedCandidates(cache, { engineKey: ENGINE, sfen: SFEN })).toBe(CANDIDATES);
    expect(lookupCachedCandidates(cache, { engineKey: OTHER_ENGINE, sfen: SFEN })).toEqual([]);
    expect(lookupCachedCandidates(cache, { engineKey: ENGINE, sfen: OTHER_SFEN })).toEqual([]);
  });

  it("まだ覚えていないエンジンを引いても、後から覚えた候補手を取り違えない", () => {
    const cache = createCandidateCache();
    lookupCachedCandidates(cache, { engineKey: OTHER_ENGINE, sfen: SFEN });
    remember(cache, ENGINE, SFEN);
    remember(cache, OTHER_ENGINE, OTHER_SFEN);

    expect(lookupCachedCandidates(cache, { engineKey: OTHER_ENGINE, sfen: SFEN })).toEqual([]);
    expect(lookupCachedCandidates(cache, { engineKey: OTHER_ENGINE, sfen: OTHER_SFEN })).toBe(
      CANDIDATES,
    );
  });

  it("キャッシュに渡す鍵は、設定の長さによらず局面の長さほどに収まる", () => {
    const cache = createCandidateCache();
    const spy = vi.spyOn(cache, "remember");
    remember(cache, ENGINE, SFEN);

    const [key] = spy.mock.calls[0]!;
    expect(key.length).toBeLessThan(SFEN.length + 10);
  });
});
