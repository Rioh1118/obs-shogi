// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const CHECKED = "4k4/9/9/9/4r4/9/9/9/4K4 b - 1";

const state = vi.hoisted(() => ({
  sfen: null as string | null,
  session: "idle" as string,
  passTurn: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const useGame = () => ({ view: { currentSfen: state.sfen }, passTurn: state.passTurn });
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

const { default: PassTurnButton } = await import("../PassTurnButton");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show(sfen: string | null, session = "idle") {
  state.sfen = sfen;
  state.session = session;
  render(<PassTurnButton className="b" iconClassName="i" />);
  return screen.getByRole("button");
}

test("押せるときは説明がボタンの名前で、押すと手番を渡す（AC-T1）", () => {
  const button = show(HIRATE);
  expect(button.getAttribute("title")).toBe("手番を渡す");
  fireEvent.click(button);
  expect(state.passTurn).toHaveBeenCalledOnce();
});

test.each([
  [CHECKED, "idle", "王手がかかっている局面では手番を渡せません"],
  [HIRATE, "starting", "対局中は検討盤を使えません"],
  [HIRATE, "live", "対局中は検討盤を使えません"],
])("押せないときは説明が理由になる（AC-T5）: %s / %s", (sfen, session, title) => {
  const button = show(sfen, session) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(button.getAttribute("title")).toBe(title);
});

test("局面が無ければ押せない", () => {
  expect((show(null) as HTMLButtonElement).disabled).toBe(true);
});
