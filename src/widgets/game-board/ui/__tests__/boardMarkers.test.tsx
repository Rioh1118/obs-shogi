// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { INSIDE_BOARD_SELECTOR } from "@/features/clear-board-selection";

vi.mock("@/entities/game", () => ({
  useGame: () => ({
    view: { pieces: null, legalMoves: [], currentTurn: 0 },
    state: { selectedPosition: null },
    selectHand: vi.fn(),
    clearSelection: vi.fn(),
  }),
}));

const { default: Square } = await import("@/widgets/game-board/ui/Square");
const { default: Hand } = await import("@/widgets/game-board/ui/Hand");

afterEach(() => cleanup());

describe("盤の内側の目印", () => {
  test("升が付ける", () => {
    const { container } = render(
      <Square x={7} y={7}>
        <span data-testid="駒" />
      </Square>,
    );

    expect(
      container.querySelector('[data-testid="駒"]')!.closest(INSIDE_BOARD_SELECTOR),
    ).not.toBeNull();
  });

  test("駒台が付ける", () => {
    const { container } = render(<Hand isSente={true} />);

    expect(container.querySelector(INSIDE_BOARD_SELECTOR)).not.toBeNull();
  });
});
