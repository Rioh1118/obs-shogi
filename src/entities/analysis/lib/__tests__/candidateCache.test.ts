import { describe, expect, it } from "vitest";

import { createCandidateCache, MAX_CACHED_POSITIONS } from "@/entities/analysis/lib/candidateCache";
import type { AnalysisCandidate } from "@/entities/engine";

const candidate = (rank: number): AnalysisCandidate => ({ rank, pv_line: [] });

describe("候補手のキャッシュ", () => {
  it("覚えた候補手を同じ鍵で引ける", () => {
    const cache = createCandidateCache();

    cache.remember("k1", [candidate(1), candidate(2)]);

    expect(cache.lookup("k1")).toEqual([candidate(1), candidate(2)]);
  });

  it("覚えていない鍵は空", () => {
    const cache = createCandidateCache();

    cache.remember("k1", [candidate(1)]);

    expect(cache.lookup("k2")).toEqual([]);
  });

  it("鍵が null なら空", () => {
    const cache = createCandidateCache();

    cache.remember("k1", [candidate(1)]);

    expect(cache.lookup(null)).toEqual([]);
  });

  it("覚えた鍵が上限を超えると、いちばん古く覚えた鍵だけを捨てる", () => {
    const cache = createCandidateCache();
    for (let i = 0; i <= MAX_CACHED_POSITIONS; i++) cache.remember(`k${i}`, [candidate(1)]);

    expect(cache.lookup("k0")).toEqual([]);
    expect(cache.lookup("k1")).toEqual([candidate(1)]);
    expect(cache.lookup(`k${MAX_CACHED_POSITIONS}`)).toEqual([candidate(1)]);
  });

  it("覚え直した鍵は新しく覚えたと数え、上限を超えても残る", () => {
    const cache = createCandidateCache();
    for (let i = 0; i < MAX_CACHED_POSITIONS; i++) cache.remember(`k${i}`, [candidate(1)]);

    cache.remember("k0", [candidate(2)]);
    cache.remember("new", [candidate(3)]);

    expect(cache.lookup("k0")).toEqual([candidate(2)]);
    expect(cache.lookup("k1")).toEqual([]);
  });

  it("同じ鍵に覚え直すと新しい方が出る", () => {
    const cache = createCandidateCache();

    cache.remember("k1", [candidate(1)]);
    cache.remember("k1", [candidate(3)]);

    expect(cache.lookup("k1")).toEqual([candidate(3)]);
  });
});
