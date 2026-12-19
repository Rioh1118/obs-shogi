// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 手の移動の帯の「検討盤」（trial-board.md の「入口」、AC-T1・AC-T4・AC-T5） */

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const state = vi.hoisted(() => ({
  sfen: null as string | null,
  inTrial: false,
  session: "idle" as string,
  enterTrial: vi.fn(),
  exitTrial: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const useGame = () => ({
    view: { currentSfen: state.sfen, trial: state.inTrial ? { rows: [], selected: 0 } : null },
    enterTrial: state.enterTrial,
    exitTrial: state.exitTrial,
  });
  const mocked = { ...actual, useGame: useGame as unknown as typeof actual.useGame };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const useGameSession = () => ({ view: { kind: state.session } });
  const mocked = {
    ...actual,
    useGameSession: useGameSession as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});
vi.mock("@/entities/keybinding", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/keybinding")>();
  const mocked = { ...actual, useCommandKey: () => null };
  return mocked satisfies typeof import("@/entities/keybinding");
});

const { default: TrialToggleButton } = await import("@/features/trial-board/ui/TrialToggleButton");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.inTrial = false;
  state.session = "idle";
});

function show({ sfen = HIRATE as string | null, inTrial = false, session = "idle" } = {}) {
  state.sfen = sfen;
  state.inTrial = inTrial;
  state.session = session;
  render(<TrialToggleButton />);
  return screen.getByRole("button", { name: "検討盤" }) as HTMLButtonElement;
}

test("棋譜盤では押していない見た目で、押すと検討盤に入る（AC-T1）", () => {
  const button = show();
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(button.getAttribute("title")).toBe("検討盤に入る");
  fireEvent.click(button);
  expect(state.enterTrial).toHaveBeenCalledOnce();
  expect(state.exitTrial).not.toHaveBeenCalled();
});

test("検討盤では押した見た目で、押すと棋譜盤に戻る（AC-T4）", () => {
  const button = show({ inTrial: true });
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(button.getAttribute("title")).toBe("棋譜盤に戻る");
  fireEvent.click(button);
  expect(state.exitTrial).toHaveBeenCalledOnce();
  expect(state.enterTrial).not.toHaveBeenCalled();
});

test.each(["starting", "live"])(
  "対局の進行が %s の間は入れず、説明が理由になる（AC-T5）",
  (session) => {
    const button = show({ session });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("title")).toBe("対局中は検討盤を使えません");
  },
);

test("局面が無ければ入れない", () => {
  expect(show({ sfen: null }).disabled).toBe(true);
});
