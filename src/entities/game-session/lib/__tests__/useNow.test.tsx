// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useNow } from "@/entities/game-session/lib/useNow";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// 動き出した描画が画面に出る前に入れ直す（layout effect にした理由）ことは、happy-dom が描かないので
// ここでは固定できない。固定するのは、止まっていた間のぶんを次の tick を待たずに入れること
test("止まっている間は進まず、動き出したら次の tick を待たずにいまの時刻を返す", () => {
  const { result, rerender } = renderHook(({ ms }) => useNow(ms), {
    initialProps: { ms: null as number | null },
  });
  expect(result.current).toBe(1_000_000);

  vi.setSystemTime(1_060_000);
  rerender({ ms: null });
  expect(result.current).toBe(1_000_000);

  rerender({ ms: 1000 });
  expect(result.current).toBe(1_060_000);

  act(() => vi.advanceTimersByTime(1000));
  expect(result.current).toBe(1_061_000);
});
