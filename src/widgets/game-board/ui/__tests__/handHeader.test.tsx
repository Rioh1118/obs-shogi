// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import HandHeader from "@/widgets/game-board/ui/HandHeader";

afterEach(cleanup);

describe("駒台の見出し", () => {
  test("長い名前も省かずに出し、題にも持つ", () => {
    const name = "あいうえおかきくけこさしすせそたちつてとなにぬねの";
    render(<HandHeader side="sente" name={name} isTurn={false} />);

    expect(screen.getByText(name).getAttribute("title")).toBe(name);
  });

  test.each([null, undefined, ""])("名前が %j なら — を出す", (name) => {
    render(<HandHeader side="gote" name={name} isTurn={false} />);

    expect(screen.getByText("—").getAttribute("title")).toBe("");
  });

  test.each([
    ["sente", "先手", "☗"],
    ["gote", "後手", "☖"],
  ] as const)("%s の印は、%s の %s", (side, label, symbol) => {
    render(<HandHeader side={side} name="名" isTurn={false} />);

    expect(screen.getByLabelText(label).textContent).toBe(symbol);
  });

  test("盤を回したときは、見出しだけ回し戻す", () => {
    const { container } = render(<HandHeader side="sente" name="名" boardRotated isTurn={false} />);

    expect(container.querySelector(".hand-header--counterRotate")).not.toBeNull();
  });

  test.each(["sente", "gote"] as const)("%s の手番なら、名前に添えて手番と出す", (side) => {
    render(<HandHeader side={side} name="名" isTurn />);

    expect(screen.getByText("手番")).toBeTruthy();
  });

  test.each([
    ["sente", false, true],
    ["gote", false, false],
    ["sente", true, false],
    ["gote", true, true],
  ] as const)("%s は、盤の反転が %s なら、手前側かどうかが %s", (side, boardRotated, near) => {
    const { container } = render(
      <HandHeader side={side} name="名" boardRotated={boardRotated} isTurn />,
    );

    expect(container.querySelector(".hand-header--near") !== null).toBe(near);
  });

  test("手番でない間も、手番の語の場所を残す", () => {
    const { container } = render(<HandHeader side="sente" name="名" isTurn={false} />);

    expect(container.querySelector(".hand-header__turn")).not.toBeNull();
  });

  test("手番でない側には出さない", () => {
    const { container } = render(<HandHeader side="sente" name="名" isTurn={false} />);

    expect(container.textContent).toBe("☗名");
  });
});
