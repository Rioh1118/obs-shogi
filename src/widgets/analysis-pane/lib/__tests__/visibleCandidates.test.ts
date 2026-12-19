import { describe, expect, it, vi } from "vitest";

import type { EngineStatus } from "@/entities/analysis";
import type { AnalysisCandidate } from "@/entities/engine";
import {
  candidatesAreFromBook,
  candidatesAreStale,
  visibleCandidatesOf,
} from "@/widgets/analysis-pane/lib/visibleCandidates";

const live: AnalysisCandidate[] = [{ rank: 1, pv_line: ["7g7f"] }];
const cached: AnalysisCandidate[] = [{ rank: 1, pv_line: ["2g2f"] }];

const show = (status: EngineStatus, isAnalyzing: boolean, analyzedSfen: string) =>
  visibleCandidatesOf({
    status,
    analysis: { isAnalyzing, candidates: live, analyzedSfen },
    currentSfen: "P1",
    lookupCached: () => cached,
  });

/** `engine-standardization.md` の「候補手の見え方」の表 */
describe("候補手の見え方", () => {
  it.each(["analyzing", "finished"] as const)("%s は盤と同じ局面の結果だけを出す", (status) => {
    expect(show(status, true, "P1")).toBe(live);
    expect(show(status, true, "P0")).toEqual([]);
  });

  it.each(["starting", "unresponsive", "exited", "failed", "cancelled"] as const)(
    "%s は盤と同じ局面なら結果を残し、違えばキャッシュを出す",
    (status) => {
      expect(show(status, true, "P1")).toBe(live);
      expect(show(status, true, "P0")).toBe(cached);
    },
  );

  it("待機中はキャッシュを出す", () => {
    expect(show("standing-by", false, "P1")).toBe(cached);
  });

  it("エンジンが動いていない間だけ薄く出す", () => {
    const stale: EngineStatus[] = [
      "no-engine",
      "starting",
      "unresponsive",
      "exited",
      "failed",
      "cancelled",
    ];
    const fresh: EngineStatus[] = ["standing-by", "analyzing", "finished"];
    expect(stale.every(candidatesAreStale)).toBe(true);
    expect(fresh.some(candidatesAreStale)).toBe(false);
  });
});

describe("キャッシュを引くのは、キャッシュを出す分岐だけ", () => {
  const lookups = (status: EngineStatus, isAnalyzing: boolean, analyzedSfen: string) => {
    const lookupCached = vi.fn(() => cached);
    visibleCandidatesOf({
      status,
      analysis: { isAnalyzing, candidates: live, analyzedSfen },
      currentSfen: "P1",
      lookupCached,
    });
    return lookupCached.mock.calls.length;
  };

  it.each(["analyzing", "finished"] as const)("%s は局面に関わらず引かない", (status) => {
    expect(lookups(status, true, "P1")).toBe(0);
    expect(lookups(status, true, "P0")).toBe(0);
  });

  it("読んでいて盤と同じ局面の結果があれば引かない", () => {
    expect(lookups("starting", true, "P1")).toBe(0);
  });

  it("キャッシュを出すときは1回だけ引く", () => {
    expect(lookups("starting", true, "P0")).toBe(1);
    expect(lookups("standing-by", false, "P1")).toBe(1);
  });
});

describe("candidatesAreFromBook", () => {
  const book = { rank: 1, pv_line: ["7g7f"], from_book: true };
  const searched = { rank: 2, pv_line: ["2g2f"], from_book: false };

  it("全部が定跡の手のときだけ真", () => {
    expect(candidatesAreFromBook([book])).toBe(true);
    expect(candidatesAreFromBook([book, searched])).toBe(false);
    expect(candidatesAreFromBook([{ rank: 1, pv_line: [] }])).toBe(false);
  });

  it("候補手が無ければ偽", () => {
    expect(candidatesAreFromBook([])).toBe(false);
  });
});
