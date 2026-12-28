// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import type { PositionHit } from "@/entities/search";
import { useOrderedPositionHits } from "@/features/position-search/model/useOrderedPositionHits";

const CURRENT = "/root/open.kif";

function hitAt(fileId: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: fileId }, cursor: { tesuu: 1, forkPointers: [] } };
}

const resolve = vi.fn((hit: PositionHit) =>
  hit.occ.fileId % 2 === 0 ? CURRENT : `/root/${hit.occ.fileId}.kif`,
);

function grow(hits: PositionHit[], n: number): PositionHit[] {
  return [...hits, ...Array.from({ length: n }, (_, i) => hitAt(hits.length + i))];
}

beforeEach(() => {
  resolve.mockClear();
});

describe("useOrderedPositionHits", () => {
  test("開いている棋譜のヒットを先頭へ寄せ、元の相対順序を保つ", () => {
    const hits = [hitAt(0), hitAt(1), hitAt(2), hitAt(3), hitAt(4)];
    const { result } = renderHook(() => useOrderedPositionHits(hits, resolve, CURRENT));

    expect(result.current.map((h) => h.occ.fileId)).toEqual([0, 2, 4, 1, 3]);
  });

  test("開いている棋譜が無ければ、届いた順のまま返す", () => {
    const hits = [hitAt(0), hitAt(1)];
    const { result } = renderHook(() => useOrderedPositionHits(hits, resolve, null));

    expect(result.current).toBe(hits);
    expect(resolve).not.toHaveBeenCalled();
  });

  test("届くたびに全件を振り分け直さない", () => {
    let hits: PositionHit[] = [];
    const { result, rerender } = renderHook(() => useOrderedPositionHits(hits, resolve, CURRENT));

    for (let i = 0; i < 10; i++) {
      hits = grow(hits, 2);
      rerender();
    }

    expect(result.current).toHaveLength(20);
    expect(resolve.mock.calls.length).toBeLessThanOrEqual(20);
  });

  test("増えていないのに描き直されただけなら、1件も振り分けない", () => {
    const hits = [hitAt(0), hitAt(1)];
    const { result, rerender } = renderHook(() => useOrderedPositionHits(hits, resolve, CURRENT));
    const first = result.current;
    resolve.mockClear();

    rerender();

    expect(resolve).not.toHaveBeenCalled();
    expect(result.current).toBe(first);
  });

  test("増えたら別の配列になる", () => {
    let hits = [hitAt(0), hitAt(1)];
    const { result, rerender } = renderHook(() => useOrderedPositionHits(hits, resolve, CURRENT));
    const first = result.current;

    hits = grow(hits, 2);
    rerender();

    expect(result.current).not.toBe(first);
    expect(result.current).toHaveLength(4);
  });

  test("開いている棋譜が変わったら振り分け直す", () => {
    const hits = [hitAt(0), hitAt(1), hitAt(2)];
    let currentAbs = CURRENT;
    const { result, rerender } = renderHook(() =>
      useOrderedPositionHits(hits, resolve, currentAbs),
    );
    expect(result.current.map((h) => h.occ.fileId)).toEqual([0, 2, 1]);

    currentAbs = "/root/1.kif";
    rerender();

    expect(result.current.map((h) => h.occ.fileId)).toEqual([1, 0, 2]);
  });

  test("同じ長さのまま実体が入れ替わったら振り分け直す", () => {
    let hits = [hitAt(0), hitAt(1), hitAt(2)];
    const { result, rerender } = renderHook(() => useOrderedPositionHits(hits, resolve, CURRENT));
    const first = result.current;
    expect(first.map((h) => h.occ.fileId)).toEqual([0, 2, 1]);

    hits = [hitAt(0), hitAt(1), hitAt(2)];
    rerender();

    expect(result.current.map((h) => h.occ.fileId)).toEqual([0, 2, 1]);
    expect(result.current.every((h) => hits.includes(h))).toBe(true);
    expect(result.current.some((h) => first.includes(h))).toBe(false);
  });
});
