// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ClocksView, GameId, GameSessionView } from "@/entities/game-session";

/**
 * 対局の行（ADR-0011 決定2、`design-system/design_system/components/clock.md`）。
 * 時計の値の計算は `entities/game-session/lib/__tests__/clock.test.ts` が見る。ここは出し方だけ。
 */

const NOW = 1_000_000;

const state = vi.hoisted(() => ({
  view: { kind: "idle", eventsUnavailable: null } as unknown,
  elsewhere: false,
  openRecord: vi.fn(),
}));

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({ view: state.view })) as unknown as typeof actual.useGameSession,
    useNow: () => NOW,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});

vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    useRecordOnBoard: () => ({ elsewhere: state.elsewhere, openRecord: state.openRecord }),
  };
  return mocked satisfies typeof import("@/features/game-record");
});

const { default: GameRow } = await import("../GameRow");

function live(clocks: ClocksView | null, toMove: "black" | "white" = "black"): GameSessionView {
  return {
    kind: "live",
    gameId: "g1" as GameId,
    blackName: "あなた",
    whiteName: "YaneuraOu",
    usiMoves: [],
    decidedMoves: [],
    rulingFailure: null,
    humanSides: ["black"],
    toMove,
    clocks,
    awaitingRuling: false,
  };
}

const sides = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>(".game-row__side"),
];

beforeEach(() => {
  state.view = { kind: "idle", eventsUnavailable: null };
  state.elsewhere = false;
  state.openRecord.mockReset();
});

afterEach(() => cleanup());

describe("対局の行", () => {
  test("対局中だけ出る", () => {
    const { container } = render(<GameRow />);
    expect(container.innerHTML).toBe("");
  });

  test("値が届く前は — を出し、手番を示さない", () => {
    state.view = live(null);
    const { container } = render(<GameRow />);

    expect(sides(container).map((side) => side.textContent)).toEqual(["☖YaneuraOu—", "☗あなた—"]);
    expect(container.querySelector(".game-row__side--turn")).toBeNull();
  });

  test("動いている側と止まっている側を別の見た目にし、手番は toMove で付ける", () => {
    state.view = live({
      black: { mainMs: 60_000, byoyomiMs: 30_000 },
      white: { mainMs: 120_000, byoyomiMs: 30_000 },
      running: { side: "black", mainZeroAt: NOW + 5_000, byoyomiZeroAt: NOW + 35_000 },
    });
    const { container } = render(<GameRow />);
    const [white, black] = sides(container);

    expect(white.className).not.toContain("--turn");
    expect(black.className).toContain("--turn");
    expect(white.querySelector(".game-row__clock")!.className).toContain("--stopped");
    expect(black.querySelector(".game-row__clock")!.className).toContain("--running");
    expect(black.textContent).toBe("☗あなた0:05秒読み0:30");
    expect(black.getAttribute("aria-label")).toBe("☗先手 あなた 残り 5秒 秒読み 30秒 手番");
  });

  test("秒読みが無い対局では秒読みの欄を出さない", () => {
    state.view = live({
      black: { mainMs: 60_000, byoyomiMs: 0 },
      white: { mainMs: 60_000, byoyomiMs: 0 },
      running: null,
    });
    const { container } = render(<GameRow />);

    expect(container.querySelector(".game-row__byoyomi")).toBeNull();
  });

  /** AC-P24 */
  test("盤が別の棋譜を開いていたら、押すと記録先を開くボタンを出す", () => {
    state.view = live(null);
    state.elsewhere = true;
    render(<GameRow />);

    fireEvent.click(screen.getByRole("button", { name: "盤は別の棋譜です。記録先を開く" }));
    expect(state.openRecord).toHaveBeenCalledTimes(1);
  });
});
