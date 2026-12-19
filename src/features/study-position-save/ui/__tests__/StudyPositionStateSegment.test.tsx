// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { StudyPositionState } from "@/entities/study-positions/model/types";
import StudyPositionStateSegment from "@/features/study-position-save/ui/StudyPositionStateSegment";

afterEach(cleanup);

function Harness({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState<StudyPositionState>("inbox");
  return <StudyPositionStateSegment value={value} onChange={setValue} disabled={disabled} />;
}

const radio = (name: string) => screen.getByRole("radio", { name });

/** 設定の択一（OS の radio）と同じ動き */
describe("研究状態の択一", () => {
  test.each(["ArrowRight", "ArrowDown"])("%s で隣を選び、フォーカスも移る", (key) => {
    render(<Harness />);
    radio("未整理").focus();

    const notPrevented = fireEvent.keyDown(radio("未整理"), { key });

    expect(notPrevented).toBe(false);
    expect(radio("研究中").getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radio("研究中"));
  });

  test.each(["ArrowLeft", "ArrowUp"])("%s は最初から最後へ回る", (key) => {
    render(<Harness />);

    fireEvent.keyDown(radio("未整理"), { key });

    expect(radio("完了").getAttribute("aria-checked")).toBe("true");
  });

  test("組は Tab で止まる所が1つ（選んだ項目だけ）", () => {
    render(<Harness />);
    fireEvent.keyDown(radio("未整理"), { key: "ArrowRight" });

    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("tabindex"))).toEqual([
      "-1",
      "0",
      "-1",
      "-1",
    ]);
  });

  test("修飾キーを足した矢印では動かない", () => {
    render(<Harness />);

    expect(fireEvent.keyDown(radio("未整理"), { key: "ArrowRight", metaKey: true })).toBe(true);
    expect(radio("未整理").getAttribute("aria-checked")).toBe("true");
  });
});
