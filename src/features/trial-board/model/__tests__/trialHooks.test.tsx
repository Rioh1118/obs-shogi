// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";

/**
 * ページのルートで使う検討盤の2つのフック（trial-board.md の AC-T1・AC-T4・AC-T5）。
 * 盤と対局の進行は差し替え、`useCommandHandlers` に渡された操作を取り出して呼ぶ。
 */

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const state = vi.hoisted(() => ({
  inTrial: false,
  rearranging: false,
  holding: false,
  session: "idle" as string,
  toggleRearrange: vi.fn(),
  clearSelection: vi.fn(),
  enterTrial: vi.fn(),
  passTurn: vi.fn(),
  exitTrial: vi.fn(),
  handlers: {} as Record<string, { run: () => void; canRun?: () => boolean }>,
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const useGame = () => ({
    view: {
      currentSfen: HIRATE,
      trial: state.inTrial ? { rows: [], selected: 0, rearranging: state.rearranging } : null,
    },
    state: { selectedPosition: state.holding ? { type: "square", x: 7, y: 7 } : null },
    toggleRearrange: state.toggleRearrange,
    clearSelection: state.clearSelection,
    enterTrial: state.enterTrial,
    passTurn: state.passTurn,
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
  const useCommandHandlers = (_scope: string, handlers: typeof state.handlers) => {
    state.handlers = handlers;
  };
  const mocked = {
    ...actual,
    useCommandHandlers: useCommandHandlers as unknown as typeof actual.useCommandHandlers,
  };
  return mocked satisfies typeof import("@/entities/keybinding");
});

const { useTrialCommands } = await import("@/features/trial-board/model/useTrialCommands");
const { useOverlayLayer } = await import("@/shared/lib/overlayStack");
const { useEndTrialOnGameStart } =
  await import("@/features/trial-board/model/useEndTrialOnGameStart");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.inTrial = false;
  state.rearranging = false;
  state.holding = false;
  state.session = "idle";
});

describe("キーの割り当ての操作", () => {
  test("「検討盤に入る」は棋譜盤で走り、検討盤の間と対局中は走らない（AC-T1・AC-T5）", () => {
    const { rerender } = renderHook(() => useTrialCommands());
    expect(state.handlers["trial.enter"].canRun?.()).toBe(true);
    state.handlers["trial.enter"].run();
    expect(state.enterTrial).toHaveBeenCalledOnce();

    state.inTrial = true;
    rerender();
    expect(state.handlers["trial.enter"].canRun?.()).toBe(false);

    state.inTrial = false;
    state.session = "live";
    rerender();
    expect(state.handlers["trial.enter"].canRun?.()).toBe(false);
  });

  test("「手番を渡す」は検討盤の間だけ走る（AC-T1）", () => {
    const { rerender } = renderHook(() => useTrialCommands());
    expect(state.handlers["trial.passTurn"].canRun?.()).toBe(false);

    state.inTrial = true;
    rerender();
    expect(state.handlers["trial.passTurn"].canRun?.()).toBe(true);
    state.handlers["trial.passTurn"].run();
    expect(state.passTurn).toHaveBeenCalledOnce();
  });

  test("「棋譜盤に戻る」は検討盤にいる間だけ走る（AC-T4）", () => {
    const { rerender } = renderHook(() => useTrialCommands());
    expect(state.handlers["trial.exit"].canRun?.()).toBe(false);

    state.inTrial = true;
    rerender();
    expect(state.handlers["trial.exit"].canRun?.()).toBe(true);
    state.handlers["trial.exit"].run();
    expect(state.exitTrial).toHaveBeenCalledOnce();
  });
});

describe("対局を始めると検討盤を終える（game.md の T1×E20）", () => {
  test.each(["starting", "live"])("進行が %s になると棋譜盤に戻す", (kind) => {
    const { rerender } = renderHook(() => useEndTrialOnGameStart());
    expect(state.exitTrial).not.toHaveBeenCalled();

    state.session = kind;
    rerender();
    expect(state.exitTrial).toHaveBeenCalledOnce();
  });
});

describe("局面を編集する（trial-board.md の AC-T7）", () => {
  const escape = () => {
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    document.dispatchEvent(event);
    return event;
  };

  test("trial.rearrange は検討盤の中でだけ押せて、置き直しを入り切りする", () => {
    renderHook(() => useTrialCommands());
    expect(state.handlers["trial.rearrange"].canRun?.()).toBe(false);

    state.inTrial = true;
    renderHook(() => useTrialCommands());
    expect(state.handlers["trial.rearrange"].canRun?.()).toBe(true);
    state.handlers["trial.rearrange"].run();
    expect(state.toggleRearrange).toHaveBeenCalledOnce();
  });

  test("置き直している間の Esc は、駒を掴んでいれば放し、掴んでいなければ置き直しを終える", () => {
    state.inTrial = true;
    state.rearranging = true;
    state.holding = true;
    const { rerender } = renderHook(() => useTrialCommands());

    expect(escape().defaultPrevented).toBe(true);
    expect(state.clearSelection).toHaveBeenCalledOnce();
    expect(state.toggleRearrange).not.toHaveBeenCalled();

    state.holding = false;
    rerender();
    escape();
    expect(state.toggleRearrange).toHaveBeenCalledOnce();
  });

  test("置き直していない間の Esc は拾わない", () => {
    state.inTrial = true;
    renderHook(() => useTrialCommands());
    expect(escape().defaultPrevented).toBe(false);
  });

  test("置き直しを始めた後に開いたメニューや付箋があれば、Esc はそちらに譲る", () => {
    state.inTrial = true;
    state.rearranging = true;
    renderHook(() => useTrialCommands());
    // 後から開いた重なり（ContextMenu・FloatingNote・Modal と同じ参加の仕方）。リスナーは置き直しより後に張られる
    const menu = renderHook(() => useOverlayLayer(true));

    expect(escape().defaultPrevented).toBe(false);
    expect(state.toggleRearrange).not.toHaveBeenCalled();

    menu.unmount();
    escape();
    expect(state.toggleRearrange).toHaveBeenCalledOnce();
  });
});
