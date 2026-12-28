// @vitest-environment happy-dom
import { useRef } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { placeBeside } from "@/shared/lib/popoverPlacement";
import { useFixedPlacement } from "@/shared/ui/popover/useFixedPlacement";

const rowAt = (top: number) => ({ top, left: 100, right: 300, bottom: top + 20, height: 20 });

function Popover({ top = 100 }: { top?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const position = useFixedPlacement(ref, (size, viewport) =>
    placeBeside(rowAt(top), size, viewport),
  );
  return <div ref={ref} data-testid="pop" style={position} />;
}

const positionOf = () => {
  const { top, left } = screen.getByTestId("pop").style;
  return { top, left };
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
  window.innerWidth = 800;
  window.innerHeight = 600;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("表示した時点で、測った大きさの位置に配置する", () => {
  render(<Popover />);
  expect(positionOf()).toEqual({ top: "80px", left: "308px" });
});

test("ウィンドウの幅が狭くなった場合は、反対の側に配置し直す", async () => {
  render(<Popover />);

  window.innerWidth = 350;
  await act(async () => {
    window.dispatchEvent(new Event("resize"));
  });

  expect(positionOf()).toEqual({ top: "80px", left: "8px" });
});

test("内側の要素のスクロールでも、配置し直す", async () => {
  render(<Popover />);
  window.innerWidth = 350;

  await act(async () => {
    screen.getByTestId("pop").dispatchEvent(new Event("scroll"));
  });

  expect(positionOf().left).toBe("8px");
});

test("基準の位置が変わった場合は、配置し直す", () => {
  const { rerender } = render(<Popover />);
  rerender(<Popover top={300} />);
  expect(positionOf().top).toBe("280px");
});
