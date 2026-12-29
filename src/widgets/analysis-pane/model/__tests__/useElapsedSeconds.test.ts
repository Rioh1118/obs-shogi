// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useElapsedSeconds } from "@/widgets/analysis-pane/model/useElapsedSeconds";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("開始の時刻を渡したら、最初のレンダーからその時刻を基準に数える", () => {
  const seen: number[] = [];
  const startedAt = Date.now() - 5000;
  renderHook(() => seen.push(useElapsedSeconds(true, startedAt)));

  act(() => void vi.advanceTimersByTime(2000));

  expect(seen[0]).toBe(5);
  expect(seen[seen.length - 1]).toBe(7);
});

test("止めたら最後の値のまま、時計も止める", () => {
  const { result, rerender } = renderHook(({ running }) => useElapsedSeconds(running), {
    initialProps: { running: true },
  });
  act(() => void vi.advanceTimersByTime(3000));

  rerender({ running: false });
  act(() => void vi.advanceTimersByTime(3000));

  expect(result.current).toBe(3);
  expect(vi.getTimerCount()).toBe(0);
});
