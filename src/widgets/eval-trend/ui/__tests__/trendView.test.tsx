// @vitest-environment happy-dom
import { createKifuView } from "@/entities/game";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { GameSessionView } from "@/entities/game-session";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { readableCurrentMove } from "@/entities/kifu/lib/readableMove";
import { gotoPath } from "@/entities/kifu/lib/buildPlayer";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import { CHART_PADDING } from "@/widgets/eval-trend/lib/chartGeometry";

const WITH_VALUES = `手合割：平手
   1 ７六歩(77)
**対局 評価値 34
   2 ３四歩(33)
**対局 評価値 -120
   3 ２六歩(27)

変化：2手
   2 ８四歩(83)
**対局 評価値 999
`;

const NO_VALUES = `手合割：平手
   1 ７六歩(77)
*ふつうのコメント
   2 ３四歩(33)
   3 ２六歩(27)
`;

const LONG_BRANCH = `手合割：平手
   1 ７六歩(77)
**対局 評価値 30
   2 ３四歩(33)

変化：2手
   2 ８四歩(83)
   3 ２六歩(27)
   4 ８五歩(84)
   5 ２五歩(26)
   6 ３二金(41)
   7 ７八金(69)
   8 ３四歩(33)
   9 ７七角(88)
  10 ４二銀(31)
  11 ８八銀(79)
`;

const RECORD_PATH = "/ws/対局/a.kif";
const WIDTH = CHART_PADDING.left + 1000 + CHART_PADDING.right;

const state = vi.hoisted(() => ({
  player: null as KifuPlayer | null,
  cursor: null as CursorPath | null,
  loadedAbsPath: null as string | null,
  record: null as { absPath: string | null; creating?: boolean } | null,
  session: { kind: "idle", eventsUnavailable: null } as GameSessionView,
  applyCursor: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    useGame: (() => ({
      state: { cursor: state.cursor },
      view: {
        kifu: state.player ? createKifuView(state.player.kifu) : null,
        currentComments: state.player?.currentStream[state.player.tesuu]?.comments ?? [],
        currentMoveText: state.player ? readableCurrentMove(state.player) : "",
        currentTesuu: state.cursor?.tesuu ?? 0,
      },
      applyCursor: state.applyCursor,
    })) as unknown as typeof actual.useGame,
    useLoadedKifuPath: () => state.loadedAbsPath,
  };
  return mocked satisfies typeof import("@/entities/game");
});

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({ view: state.session })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});

vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    useGameRecord: (() => ({ record: state.record })) as unknown as typeof actual.useGameRecord,
  };
  return mocked satisfies typeof import("@/features/game-record");
});

const { default: TrendView, NO_VALUES_TEXT } = await import("@/widgets/eval-trend/ui/TrendView");

function showKifu(kif: string, path: CursorPath = { tesuu: 0, forkPointers: [] }) {
  const player = new KifuPlayer(parseKifuContentToJKF(kif, "kif"));
  gotoPath(player, path);
  state.player = player;
  state.cursor = path;
}

function showAsRecord(session: GameSessionView) {
  state.loadedAbsPath = RECORD_PATH;
  state.record = { absPath: RECORD_PATH };
  state.session = session;
}

const LIVE = { kind: "live" } as GameSessionView;
const OVER = { kind: "over" } as GameSessionView;

const resizeListeners = new Set<() => void>();

const originalSize = {
  width: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth"),
  height: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
};

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: WIDTH });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, value: 150 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly onResize: () => void;
      constructor(onResize: () => void) {
        this.onResize = onResize;
      }
      observe() {
        resizeListeners.add(this.onResize);
      }
      disconnect() {
        resizeListeners.delete(this.onResize);
      }
    },
  );
});

afterAll(() => {
  if (originalSize.width) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", originalSize.width);
  }
  if (originalSize.height) {
    Object.defineProperty(HTMLElement.prototype, "clientHeight", originalSize.height);
  }
  vi.unstubAllGlobals();
});

beforeEach(() => {
  state.player = null;
  state.cursor = null;
  state.loadedAbsPath = "/ws/棋譜/b.kif";
  state.record = null;
  state.session = { kind: "idle", eventsUnavailable: null };
  state.applyCursor.mockReset();
});

afterEach(() => cleanup());

function plot(container: HTMLElement): SVGSVGElement {
  const svg = container.querySelector("svg");
  if (!svg) throw new Error("グラフが描かれていない");
  svg.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
  return svg;
}

describe("推移のタブの本体", () => {
  test("AC-V10: 値が1つも無い棋譜では、グラフを出さずに文を出す", () => {
    showKifu(NO_VALUES);
    const { container } = render(<TrendView />);

    expect(screen.getByText(NO_VALUES_TEXT)).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
  });

  test.each([
    ["対局中", LIVE],
    ["終局後", OVER],
  ])(
    "AC-V15: 対局の記録先なら（%s）、値が無くても軸だけのグラフを出し、文を出さない",
    (_, session) => {
      showKifu(NO_VALUES);
      showAsRecord(session);
      const { container } = render(<TrendView />);

      expect(container.querySelector("svg")).not.toBeNull();
      expect(screen.queryByText(NO_VALUES_TEXT)).toBeNull();
    },
  );

  test("記録先でない棋譜は、対局中でも文を出す", () => {
    showKifu(NO_VALUES);
    state.record = { absPath: RECORD_PATH };
    state.session = LIVE;
    render(<TrendView />);

    expect(screen.getByText(NO_VALUES_TEXT)).toBeTruthy();
  });

  test("対局が続いている記録先は、右端を最後の手数に 10 足した位置にする", () => {
    showKifu(WITH_VALUES, { tesuu: 3, forkPointers: [] });
    const settled = render(<TrendView />);
    const xSettled = settled.getByTestId("trend-chart-now").getAttribute("x1");
    cleanup();

    showAsRecord(LIVE);
    const growing = render(<TrendView />);
    const xGrowing = growing.getByTestId("trend-chart-now").getAttribute("x1");

    expect(xSettled).toBe(String(CHART_PADDING.left + (1000 * 3) / 10));
    expect(xGrowing).toBe(String(CHART_PADDING.left + (1000 * 3) / 13));
  });

  test("盤が本譜より先の手数の分岐にいるときは、右端をその手数まで広げて縦の線を出す", () => {
    showKifu(LONG_BRANCH, { tesuu: 11, forkPointers: [{ te: 2, forkIndex: 0 }] });
    render(<TrendView />);

    expect(screen.getByTestId("trend-chart-now").getAttribute("x1")).toBe(
      String(CHART_PADDING.left + 1000),
    );
  });

  test("AC-V17: 押すと、分岐の上からでも本譜のその手数へ盤を移す", () => {
    showKifu(WITH_VALUES, { tesuu: 2, forkPointers: [{ te: 2, forkIndex: 0 }] });
    const { container } = render(<TrendView />);

    fireEvent.click(plot(container), { clientX: CHART_PADDING.left + 100 });

    expect(state.applyCursor).toHaveBeenCalledWith({ tesuu: 1, forkPointers: [] });
  });

  test("AC-V9: 下の1行は盤の手数の手と値を出す", () => {
    showKifu(WITH_VALUES, { tesuu: 2, forkPointers: [] });
    render(<TrendView />);

    expect(screen.getByText("2手目 ☖３四歩 評価値 -120")).toBeTruthy();
  });

  test("盤が分岐の上にいるときは、下の1行に分岐の手とそのコメントの値を出す", () => {
    showKifu(WITH_VALUES, { tesuu: 2, forkPointers: [{ te: 2, forkIndex: 0 }] });
    render(<TrendView />);

    expect(screen.getByText("2手目 ☖８四歩 評価値 +999")).toBeTruthy();
  });

  test("開始局面では、下の1行に「開始局面」とだけ出す", () => {
    showKifu(WITH_VALUES);
    const { container } = render(<TrendView />);

    expect(container.querySelector(".trend-view__value")?.textContent).toBe("開始局面");
  });

  test("記録先の棋譜を作っている間は、対局が始まる前でも軸だけのグラフを出す", () => {
    showKifu(NO_VALUES);
    showAsRecord({ kind: "idle", eventsUnavailable: null } as GameSessionView);
    state.record = { absPath: RECORD_PATH, creating: true };
    const { container } = render(<TrendView />);

    expect(container.querySelector("svg")).not.toBeNull();
  });

  test("領域の大きさが変わったら、グラフの大きさを合わせる", () => {
    showKifu(WITH_VALUES);
    const { container, unmount } = render(<TrendView />);
    const box = container.querySelector(".trend-view__chart")!;
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 500 });

    act(() => resizeListeners.forEach((notify) => notify()));
    expect(container.querySelector("svg")?.getAttribute("width")).toBe("500");

    unmount();
    expect(resizeListeners.size).toBe(0);
  });
});
