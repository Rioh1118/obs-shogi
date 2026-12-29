// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ClocksView, GameId, GameSessionView } from "@/entities/game-session";

const NOW = 1_000_000;

const state = vi.hoisted(() => ({
  view: { kind: "idle", eventsUnavailable: null } as unknown,
  elsewhere: false,
  onBoard: false,
  humanSides: ["black"] as ("black" | "white")[],
  isGotePov: false,
  ticks: [] as (number | null)[],
}));

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({ view: state.view })) as unknown as typeof actual.useGameSession,
    useNow: (intervalMs: number | null) => {
      state.ticks.push(intervalMs);
      return NOW;
    },
  };
  return mocked satisfies typeof import("@/entities/game-session");
});

vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    useRecordOnBoard: () => ({
      onBoard: state.onBoard,
      elsewhere: state.elsewhere,
      openRecord: () => {},
    }),
    useGameRecord: (() => ({
      record: { humanSides: state.humanSides },
      startRecordedGame: async () => null,
    })) as unknown as typeof actual.useGameRecord,
  };
  return mocked satisfies typeof import("@/features/game-record");
});

vi.mock("@/features/board-orientation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/board-orientation")>();
  const mocked = {
    ...actual,
    useBoardOrientation: () => ({ isGotePov: state.isGotePov, toggle: () => {} }),
  };
  return mocked satisfies typeof import("@/features/board-orientation");
});

const { default: StandClock } = await import("@/widgets/game-clock/ui/StandClock");

function live(
  clocks: ClocksView | null,
  toMove: "black" | "white" = "black",
  blackName = "あなた",
): GameSessionView {
  return {
    kind: "live",
    gameId: "g1" as GameId,
    blackName,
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

const RUNNING_BLACK: ClocksView = {
  black: { mainMs: 60_000, byoyomiMs: 30_000 },
  white: { mainMs: 120_000, byoyomiMs: 30_000 },
  running: { side: "black", mainZeroAt: NOW + 5_000, byoyomiZeroAt: NOW + 35_000 },
};

const clockOf = (container: HTMLElement) => container.querySelector<HTMLElement>(".stand-clock")!;
const main = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(".stand-clock__main")!;

beforeEach(() => {
  state.view = { kind: "idle", eventsUnavailable: null };
  state.elsewhere = false;
  state.onBoard = false;
  state.humanSides = ["black"];
  state.isGotePov = false;
  state.ticks = [];
});

afterEach(() => cleanup());

describe("駒台の脇の時計", () => {
  test("対局中だけ出る", () => {
    state.onBoard = true;
    for (const side of ["black", "white"] as const) {
      expect(render(<StandClock side={side} />).container.innerHTML).toBe("");
    }
  });

  test("値が届く前は — を出し、手番を示さない", () => {
    state.view = live(null);
    const { container } = render(<StandClock side="black" />);

    expect(clockOf(container).textContent).toBe("—");
    expect(clockOf(container).getAttribute("aria-label")).toBe("☗先手 あなた");
    expect(clockOf(container).className).not.toContain("--turn");
  });

  test("動いている側は手番の印を付けて強く出し、止まっている側は弱く出す", () => {
    state.view = live(RUNNING_BLACK);
    const black = render(<StandClock side="black" />).container;
    const white = render(<StandClock side="white" />).container;

    expect(clockOf(black).className).toContain("--turn");
    expect(clockOf(white).className).not.toContain("--turn");
    expect(main(black).className).toContain("--running");
    expect(main(white).className).toContain("--stopped");
    expect(clockOf(black).textContent).toBe("0:05秒読み 0:30");
    expect(clockOf(black).getAttribute("aria-label")).toBe(
      "☗先手 あなた 残り 5秒 秒読み 30秒 手番",
    );
  });

  test("手番の印は時計の動きでなく toMove で付ける", () => {
    state.view = live({ ...RUNNING_BLACK, running: null }, "white");
    const { container } = render(<StandClock side="white" />);

    expect(clockOf(container).className).toContain("--turn");
  });

  test("時計が動いている間だけ、時刻を取り直す", () => {
    state.view = live(RUNNING_BLACK);
    render(<StandClock side="black" />);
    expect(state.ticks[0]).toBeGreaterThan(0);

    state.ticks = [];
    state.view = live({ ...RUNNING_BLACK, running: null });
    render(<StandClock side="black" />);
    expect(state.ticks).toEqual([null]);
  });

  test("1時間以上の数字だけ、幅に収まる大きさにする", () => {
    state.view = live({
      black: { mainMs: 5_320_000, byoyomiMs: 0 },
      white: { mainMs: 60_000, byoyomiMs: 0 },
      running: null,
    });
    const long = render(<StandClock side="black" />).container;
    const short = render(<StandClock side="white" />).container;

    expect(main(long).className).toContain("--hours");
    expect(main(short).className).not.toContain("--hours");
  });

  test("残り10秒以下で動いている側は、危ない見た目にする", () => {
    state.view = live({
      ...RUNNING_BLACK,
      running: { side: "black", mainZeroAt: NOW, byoyomiZeroAt: NOW + 7_000 },
    });
    const { container } = render(<StandClock side="black" />);

    expect(main(container).className).toContain("--urgent");
    expect(clockOf(container).textContent).toBe("秒読み0:07");
  });

  test("秒読みが無い対局では秒読みを添えない", () => {
    state.view = live({
      black: { mainMs: 60_000, byoyomiMs: 0 },
      white: { mainMs: 60_000, byoyomiMs: 0 },
      running: null,
    });
    const { container } = render(<StandClock side="black" />);

    expect(container.querySelector(".stand-clock__byoyomi")).toBeNull();
  });

  test("盤が別の棋譜を開いている間は、「対局の時計」と対局者名を添える", () => {
    state.view = live(null);
    state.elsewhere = true;
    const { container } = render(<StandClock side="black" />);

    expect(clockOf(container).className).toContain("--elsewhere");
    expect(container.querySelector(".stand-clock__caption")!.textContent).toBe("対局の時計");
    expect(container.querySelector(".stand-clock__who")!.textContent).toBe("☗あなた");
  });

  test("名前が空の対局者は、名前を作らず先手・後手で示す", () => {
    state.view = live(null, "black", "");
    state.elsewhere = true;
    const { container } = render(<StandClock side="black" />);

    expect(container.querySelector(".stand-clock__who")!.textContent).toBe("☗先手");
  });

  test("揃えと余白は画面の上下で決める。盤を回すと、後手の時計が下の駒台の脇へ移る", () => {
    state.view = live(null);
    const upright = render(<StandClock side="white" />).container;
    expect(clockOf(upright).className).toContain("stand-clock--top");
    cleanup();

    state.isGotePov = true;
    const rotated = render(<StandClock side="white" />).container;
    expect(clockOf(rotated).className).toContain("stand-clock--bottom");
    const black = render(<StandClock side="black" />).container;
    expect(clockOf(black).className).toContain("stand-clock--top");
  });

  test("盤が記録先を開いている間は、対局者名を添えない（駒台の上の名前と重なる）", () => {
    state.view = live(null);
    const { container } = render(<StandClock side="black" />);

    expect(container.querySelector(".stand-clock__who")).toBeNull();
  });
});

describe("始めている間（V0）", () => {
  test("盤が記録先を開いていれば、エンジンの側だけに「起動中…」を出す", () => {
    state.view = { kind: "starting" };
    state.onBoard = true;

    const engine = render(<StandClock side="white" />);
    expect(engine.container.textContent).toBe("起動中…");
    expect(engine.getByRole("status")).toBeTruthy();
    cleanup();

    const human = render(<StandClock side="black" />);
    expect(human.container.textContent).toBe("");
  });

  test("盤が別の棋譜を開いていれば出さない", () => {
    state.view = { kind: "starting" };
    state.elsewhere = true;

    const { container } = render(<StandClock side="white" />);
    expect(container.textContent).toBe("");
  });

  test("エンジン同士なら両方の側に出す", () => {
    state.view = { kind: "starting" };
    state.onBoard = true;
    state.humanSides = [];

    for (const side of ["black", "white"] as const) {
      const { container } = render(<StandClock side={side} />);
      expect(container.textContent).toBe("起動中…");
      cleanup();
    }
  });
});
