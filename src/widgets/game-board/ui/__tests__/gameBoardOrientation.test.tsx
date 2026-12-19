// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";

/**
 * 盤の向きは `GameBoard` が自分で取る。呼び出し側から prop で降ってこない。
 *
 * 対局者名を自力で取っている（`useGame`）のに向きだけ上から受け取るのは一貫していない。
 * prop で渡すと、渡し忘れても既定値で描けてしまい、盤が回らなくなるだけで
 * 型でもレンダでも落ちない。
 *
 * あわせて、`GameBoard` が向きを落とす側を持っていないことも見る（持たせると何が
 * 壊れるかは `BoardOrientationBridge` の doc）。
 * ここで動かせるのは `GameBoard` が読むもの（`useGame` の `state.jkf`）だけなので、
 * **見ているのは「盤が自分から `pov` を触らない」まで。** 合図（`loadedAbsPath`）で
 * 落ちる／落ちないは `src/features/board-orientation/model/__tests__/` が持つ。
 */

const game = { state: { jkf: null as unknown }, view: { currentTurn: 0 } };

vi.mock("@/entities/game", () => ({
  useGame: () => game,
}));

const { default: GameBoard } = await import("@/widgets/game-board/ui/GameBoard");

const app = (search: string) => (
  <MemoryRouter initialEntries={[`/app${search}`]}>
    <GameBoard topLeft={null} center={null} bottomRight={null} />
  </MemoryRouter>
);

beforeEach(() => {
  game.state.jkf = null;
});

afterEach(() => cleanup());

describe("盤の向き（盤の側）", () => {
  test("`?pov=gote` なら盤が回る", () => {
    const { container } = render(app("?pov=gote"));

    expect(container.querySelector(".game-board--rotated")).not.toBeNull();
  });

  test("`pov` が無ければ既定（先手が手前）", () => {
    const { container } = render(app(""));

    expect(container.querySelector(".game-board--rotated")).toBeNull();
  });

  test.each([
    ["", "⛉", "☗"],
    ["?pov=gote", "☖", "⛊"],
  ])("`%s` では、手前の側に駒の印、向こうの側に回した印を出す", (search, gote, sente) => {
    render(app(search));

    expect(screen.getByLabelText("後手").textContent).toBe(gote);
    expect(screen.getByLabelText("先手").textContent).toBe(sente);
  });

  test("描き直しても、盤は自分から `pov` を落とさない", () => {
    game.state.jkf = { header: { 先手: "a" } };
    const view = render(app("?pov=gote"));

    game.state.jkf = { header: { 先手: "b" } };
    view.rerender(app("?pov=gote"));

    expect(view.container.querySelector(".game-board--rotated")).not.toBeNull();
  });
});
