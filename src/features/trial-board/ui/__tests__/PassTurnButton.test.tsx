// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const CHECKED = "4k4/9/9/9/4r4/9/9/9/4K4 b - 1";

const state = vi.hoisted(() => ({
  sfen: null as string | null,
  inTrial: true,
  passTurn: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const useGame = () => ({
    view: { currentSfen: state.sfen, trial: state.inTrial ? { rows: [], selected: 0 } : null },
    passTurn: state.passTurn,
  });
  const mocked = { ...actual, useGame: useGame as unknown as typeof actual.useGame };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/entities/keybinding", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/keybinding")>();
  const mocked = { ...actual, useCommandKey: () => null };
  return mocked satisfies typeof import("@/entities/keybinding");
});

const { default: PassTurnButton } = await import("@/features/trial-board/ui/PassTurnButton");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.inTrial = true;
});

function show(sfen: string | null) {
  state.sfen = sfen;
  render(<PassTurnButton />);
  return screen.getByRole("button", { name: "手番を渡す" }) as HTMLButtonElement;
}

test("検討盤で押すと手番を渡す。説明はボタンの名前（AC-T1）", () => {
  const button = show(HIRATE);
  expect(button.getAttribute("title")).toBe("手番を渡す");
  fireEvent.click(button);
  expect(state.passTurn).toHaveBeenCalledOnce();
});

test("王手がかかっていると押せず、説明が理由になる（AC-T5）", () => {
  const button = show(CHECKED);
  expect(button.disabled).toBe(true);
  expect(button.getAttribute("title")).toBe("王手がかかっている局面では手番を渡せません");
});

test("棋譜盤では押せない", () => {
  state.inTrial = false;
  expect(show(HIRATE).disabled).toBe(true);
});
