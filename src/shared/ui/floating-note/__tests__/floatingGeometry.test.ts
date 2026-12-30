// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  bottomBandsTop,
  computeAnchoredPos,
  moveGeometry,
  resizeGeometry,
} from "@/shared/ui/floating-note/floatingGeometry";

const VIEWPORT = { width: 1000, height: 800 };

function anchorAt(top: number, height = 30): HTMLElement {
  const anchor = document.createElement("button");
  vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({
    top,
    bottom: top + height,
    left: 600,
    right: 640,
    width: 40,
    height,
    x: 600,
    y: top,
    toJSON: () => ({}),
  });
  return anchor;
}

beforeEach(() => {
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(VIEWPORT.width);
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(VIEWPORT.height);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("要素が画面の中にあるとき", () => {
  test("下に収まれば、下に置く", () => {
    expect(computeAnchoredPos(anchorAt(100), 300)).toEqual({
      left: 600,
      top: 138,
      maxHeight: 654,
      placement: "bottom",
    });
  });

  test("下に収まらず上の方が広ければ、上に置く", () => {
    expect(computeAnchoredPos(anchorAt(700), 300)).toEqual({
      left: 600,
      bottom: 108,
      maxHeight: 684,
      placement: "top",
    });
  });
});

describe("一覧が流れて、要素が画面の外へ出たとき", () => {
  test("上へ出たら、画面の上端に残す", () => {
    expect(computeAnchoredPos(anchorAt(-3000), 300)).toEqual({
      left: 600,
      top: 8,
      maxHeight: 784,
      placement: "bottom",
    });
  });

  test("下へ出たら、画面の下端に残す", () => {
    expect(computeAnchoredPos(anchorAt(5000), 300)).toEqual({
      left: 600,
      bottom: 8,
      maxHeight: 784,
      placement: "top",
    });
  });
});

describe("上の帯の下端より上には置かない", () => {
  const TITLEBAR_BOTTOM = 78;
  const note = { top: 100, left: 100, width: 300, height: 200 };

  test("要素が帯の裏へ流れても、付箋は帯の下に置く", () => {
    expect(computeAnchoredPos(anchorAt(-3000), 300, TITLEBAR_BOTTOM)).toMatchObject({
      top: TITLEBAR_BOTTOM + 8,
      placement: "bottom",
    });
  });

  test("上に開くときも、帯の下端までの高さに収める", () => {
    expect(computeAnchoredPos(anchorAt(600), 300, TITLEBAR_BOTTOM)).toMatchObject({
      bottom: VIEWPORT.height - 600 + 8,
      maxHeight: 600 - TITLEBAR_BOTTOM - 16,
      placement: "top",
    });
  });

  test("掴んで上へ動かしても、タイトルバーの下で止まる", () => {
    expect(moveGeometry(note, { dx: 0, dy: -500 }, TITLEBAR_BOTTOM).top).toBe(TITLEBAR_BOTTOM + 4);
  });

  test("上の辺を広げても、タイトルバーの下で止まる", () => {
    expect(resizeGeometry(note, "n", { dx: 0, dy: -500 }, TITLEBAR_BOTTOM).top).toBe(
      TITLEBAR_BOTTOM + 4,
    );
  });
});

describe("下の通知のバーには重ねない", () => {
  const FLOOR = 680;
  const note = { top: 100, left: 100, width: 300, height: 200 };

  test("下に置くときは、バーの上端までの高さに収める", () => {
    expect(computeAnchoredPos(anchorAt(100), 300, 0, FLOOR)).toMatchObject({
      top: 138,
      maxHeight: FLOOR - 138 - 8,
    });
  });

  test("バーの上に十分な高さがなければ、要素の上に置く", () => {
    expect(computeAnchoredPos(anchorAt(500), 300, 0, FLOOR)).toMatchObject({
      bottom: VIEWPORT.height - 500 + 8,
      placement: "top",
    });
  });

  test("要素がバーの裏に流れても、付箋はバーの上に置く", () => {
    expect(computeAnchoredPos(anchorAt(5000), 300, 0, FLOOR)).toMatchObject({
      bottom: VIEWPORT.height - FLOOR + 8,
      placement: "top",
    });
  });

  test("移動と大きさの変更でも、バーの上端を超えない", () => {
    const offset = { dx: 0, dy: 5000 };
    expect(moveGeometry(note, offset, 0, FLOOR).top).toBe(FLOOR - note.height - 4);
    expect(resizeGeometry(note, "s", offset, 0, FLOOR).height).toBe(FLOOR - note.top - 4);
  });

  test("バーの上端は、通知と更新のバーの高さから計算する", () => {
    const { style } = document.documentElement;
    expect(bottomBandsTop()).toBe(VIEWPORT.height);
    style.setProperty("--notice-bands-h", "40px");
    style.setProperty("--update-band-h", "36px");
    try {
      expect(bottomBandsTop()).toBe(VIEWPORT.height - 76);
    } finally {
      style.removeProperty("--notice-bands-h");
      style.removeProperty("--update-band-h");
    }
  });
});
