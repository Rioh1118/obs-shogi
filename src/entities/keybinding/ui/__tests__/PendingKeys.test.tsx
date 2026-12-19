// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { setPendingKeys } from "@/entities/keybinding/model/pendingKeys";
import { PendingKeys } from "@/entities/keybinding/ui/PendingKeys";

/** 続けて打つキーの続きを待つ間の表示（AC-K34） */
afterEach(() => {
  cleanup();
  setPendingKeys(null);
});

describe("PendingKeys", () => {
  test("待っていなければ何も描かない", () => {
    const view = render(<PendingKeys />);
    expect(view.container.innerHTML).toBe("");
  });

  test("押したキーを1打ずつキーの部品で並べ、「続きを待っています…」を添える。やめたら消える", () => {
    render(<PendingKeys />);
    act(() => setPendingKeys(["Space", "F"]));

    const status = screen.getByRole("status");
    expect([...status.querySelectorAll("kbd")].map((key) => key.textContent)).toEqual([
      "Space",
      "F",
    ]);
    expect(status.textContent).toContain("続きを待っています…");

    act(() => setPendingKeys(null));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
