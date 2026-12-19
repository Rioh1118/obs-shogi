// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { StudyPositionState } from "@/entities/study-positions/model/types";
import StateTabNav from "@/features/study-positions-manager/ui/StateTabNav";

afterEach(cleanup);

function Harness() {
  const [value, setValue] = useState<StudyPositionState | null>(null);
  return <StateTabNav value={value} onChange={setValue} counts={{}} totalCount={0} />;
}

const tab = (label: string) =>
  screen
    .getAllByRole("tab")
    .find((t) => t.querySelector(".state-tab-nav__label")?.textContent === label)!;

/** ドックのタブと同じ動き（APG の Tabs） */
describe("状態のタブの並び", () => {
  test("→ で隣のタブを選び、フォーカスも移る", () => {
    render(<Harness />);
    tab("全て").focus();

    const notPrevented = fireEvent.keyDown(tab("全て"), { key: "ArrowRight" });

    expect(notPrevented).toBe(false);
    expect(tab("未整理").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("未整理"));
  });

  test("← は最初から最後へ回る", () => {
    render(<Harness />);

    fireEvent.keyDown(tab("全て"), { key: "ArrowLeft" });

    expect(tab("完了").getAttribute("aria-selected")).toBe("true");
  });

  test("選んでいないタブは Tab の順から外れる", () => {
    render(<Harness />);
    fireEvent.keyDown(tab("全て"), { key: "ArrowRight" });

    expect(screen.getAllByRole("tab").map((t) => t.getAttribute("tabindex"))).toEqual([
      "-1",
      "0",
      "-1",
      "-1",
      "-1",
    ]);
  });

  // ↓ ↑ は一覧の選択を動かす（`StudyPositionsManagerModal` が聞く）。タブが止めると一覧が黙る
  test("↓ と修飾キーを足した → では動かず、既定の動きも止めない", () => {
    render(<Harness />);

    expect(fireEvent.keyDown(tab("全て"), { key: "ArrowDown" })).toBe(true);
    expect(fireEvent.keyDown(tab("全て"), { key: "ArrowRight", altKey: true })).toBe(true);
    expect(tab("全て").getAttribute("aria-selected")).toBe("true");
  });
});
