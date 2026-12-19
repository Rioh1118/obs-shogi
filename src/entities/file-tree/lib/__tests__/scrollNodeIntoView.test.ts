// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { nodePathMarker, scrollNodeIntoView } from "@/entities/file-tree/lib/scrollNodeIntoView";

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

test("目印を持つ行を、2フレーム待ってから見える位置へ流す", () => {
  const row = document.createElement("div");
  for (const [name, value] of Object.entries(nodePathMarker('/ws/プロ/"a".kif'))) {
    row.setAttribute(name, value);
  }
  document.body.append(row);
  const scrolled = vi.fn();
  row.scrollIntoView = scrolled;

  vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
  scrollNodeIntoView('/ws/プロ/"a".kif');
  vi.advanceTimersToNextFrame();
  expect(scrolled).not.toHaveBeenCalled();
  vi.advanceTimersToNextFrame();
  expect(scrolled).toHaveBeenCalledTimes(1);
});
