// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ClocksView, GameId, GameSessionView } from "@/entities/game-session";
import { Ok } from "@/shared/lib/result";

/**
 * 対局のタブ（本体・操作列）と終局のモーダル。状態は `docs/spec/features/game-play.md` の「状態」の V0〜V5。
 *
 * 進行と記録の書き手は差し替える。畳み込みそのものは `entities/game-session` と
 * `features/game-record` のテストが見る。ここは、どの姿で何を出し、何を押せるかだけを見る。
 */

const GAME_ID = "g1" as GameId;
const CLOCKS: ClocksView = {
  black: { mainMs: 60_000, byoyomiMs: 30_000 },
  white: { mainMs: 60_000, byoyomiMs: 30_000 },
  running: null,
};

type RecordStub = {
  absPath: string | null;
  failure: string | null;
  notCreated: boolean;
  rewrites?: boolean;
  holding: boolean;
} | null;

const state = vi.hoisted(() => ({
  view: { kind: "idle", eventsUnavailable: null } as unknown,
  record: null as unknown,
  elsewhere: false,
}));
const spies = vi.hoisted(() => ({
  resign: vi.fn(),
  abort: vi.fn(),
  openModal: vi.fn(),
  openRecord: vi.fn(),
  togglePov: vi.fn(),
}));

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({
      view: state.view,
      resign: spies.resign,
      abort: spies.abort,
    })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});

vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    useGameRecord: (() => ({ record: state.record })) as unknown as typeof actual.useGameRecord,
    useRecordOnBoard: () => ({ elsewhere: state.elsewhere, openRecord: spies.openRecord }),
  };
  return mocked satisfies typeof import("@/features/game-record");
});

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  const mocked = {
    ...actual,
    useFileTree: (() => ({ fileTree: { path: "/ws" } })) as unknown as typeof actual.useFileTree,
  };
  return mocked satisfies typeof import("@/entities/file-tree");
});

vi.mock("@/shared/lib/router/useURLParams", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/router/useURLParams")>();
  const mocked = {
    ...actual,
    useURLParams: (() => ({
      openModal: spies.openModal,
    })) as unknown as typeof actual.useURLParams,
  };
  return mocked satisfies typeof import("@/shared/lib/router/useURLParams");
});

vi.mock("@/features/board-orientation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/board-orientation")>();
  const mocked = {
    ...actual,
    useBoardOrientation: () => ({ isGotePov: false, toggle: spies.togglePov }),
  };
  return mocked satisfies typeof import("@/features/board-orientation");
});

vi.mock("@/entities/keybinding", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/keybinding")>();
  const mocked = { ...actual, useCommandKey: () => null };
  return mocked satisfies typeof import("@/entities/keybinding");
});

const { default: PlayView } = await import("../PlayView");
const { default: PlayControls } = await import("../PlayControls");
const { default: GameOverModal } = await import("../GameOverModal");
const { default: PlayNotice } = await import("../PlayNotice");

const PLAYERS = {
  gameId: GAME_ID,
  blackName: "あなた",
  whiteName: "YaneuraOu",
  usiMoves: ["7g7f", "3c3d"],
  decidedMoves: [],
  rulingFailure: null,
};

function live(over: Partial<Extract<GameSessionView, { kind: "live" }>> = {}): GameSessionView {
  return {
    kind: "live",
    ...PLAYERS,
    humanSides: ["black"],
    toMove: "black",
    clocks: CLOCKS,
    awaitingRuling: false,
    ...over,
  };
}

function over(
  result: Extract<GameSessionView, { kind: "over" }>["result"],
  extra: Partial<Extract<GameSessionView, { kind: "over" }>> = {},
): GameSessionView {
  return {
    kind: "over",
    ...PLAYERS,
    result,
    ruledEnding: null,
    clocks: CLOCKS,
    engineClosed: true,
    closeFailure: null,
    ...extra,
  };
}

function setRecord(record: RecordStub) {
  state.record = record;
}

const RECORD: RecordStub = {
  absPath: "/ws/対局/a.kif",
  failure: null,
  notCreated: false,
  holding: true,
};

beforeEach(() => {
  state.view = { kind: "idle", eventsUnavailable: null };
  state.record = null;
  state.elsewhere = false;
  for (const spy of Object.values(spies)) spy.mockReset();
  spies.resign.mockResolvedValue(Ok(undefined));
  spies.abort.mockResolvedValue(Ok(undefined));
});

afterEach(() => cleanup());

describe("対局のタブの本体", () => {
  test("V0: 始めている間は、エンジンを起動していることと、その後にすることを言う", () => {
    state.view = { kind: "starting" };
    render(<PlayView />);

    expect(screen.getByRole("status").textContent).toBe("始めています…");
    expect(screen.getByText(/評価関数の読み込みに数十秒かかることがあります/)).toBeTruthy();
  });

  /** AC-P18 */
  test("V4: 始められなかった理由と、棋譜を作成していないことと、やり直す", () => {
    state.view = { kind: "failed", message: "エンジンが起動しない" };
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toBe(
      "対局を始められませんでした（エンジンが起動しない）。棋譜は作成していません。",
    );
    fireEvent.click(screen.getByRole("button", { name: "やり直す" }));
    expect(spies.openModal).toHaveBeenCalledWith("game-start");
  });

  /** AC-P19 */
  test("V5: 棋譜を作成できずに中断したら、結果ではなく作れなかった理由とやり直すを出す", () => {
    state.view = over({ winner: null, reason: "aborted", detail: null });
    setRecord({
      absPath: null,
      failure: "棋譜を作成できなかったので…",
      notCreated: true,
      holding: false,
    });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toBe("棋譜を作成できなかったので…");
    expect(screen.queryByText("勝敗なし")).toBeNull();
    expect(screen.getByRole("button", { name: "やり直す" })).toBeTruthy();
  });

  test("V1: 対局者2つ（後手が上）、人かエンジンか、手数、裁定中、記録先", () => {
    state.view = live({ awaitingRuling: true });
    setRecord(RECORD);
    const { container } = render(<PlayView />);

    const players = [...container.querySelectorAll(".play-view__player")].map(
      (row) => row.textContent,
    );
    expect(players).toEqual(["☖YaneuraOuエンジン", "☗あなた人"]);
    expect(screen.getByText("2手")).toBeTruthy();
    expect(screen.getByText("裁定中")).toBeTruthy();
    expect(screen.getByText("/対局/a.kif")).toBeTruthy();
  });

  test("V1: 記録先に書けなかったら帯を出し、作れなかった理由とは混ぜない", () => {
    state.view = live();
    setRecord({ ...RECORD!, failure: "フォルダがありません" });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toContain(
      "記録先の棋譜に書けませんでした（フォルダがありません）",
    );
  });

  /** AC-P24 の帯の側 */
  test("V1: 盤が別の棋譜を開いていたら、記録先を開くボタンを出す", () => {
    state.view = live();
    setRecord(RECORD);
    state.elsewhere = true;
    render(<PlayView />);

    fireEvent.click(screen.getByRole("button", { name: "記録先を開く" }));
    expect(spies.openRecord).toHaveBeenCalledTimes(1);
  });

  test("V3: 勝敗・理由・手数と、エンジンを終了できなかった帯", () => {
    state.view = over(
      { winner: "white", reason: "resign", detail: null },
      { closeFailure: "応答なし" },
    );
    setRecord(RECORD);
    render(<PlayView />);

    expect(screen.getByText("☖後手の勝ち")).toBeTruthy();
    expect(screen.getByText("投了 ／ 2手")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "エンジンを終了できませんでした（応答なし）",
    );
  });
});

describe("記録先の行と帯の言い分け", () => {
  test("始まりきらずに終局した対局では、記録先を「作成しています」と言わない", () => {
    state.view = over({ winner: "black", reason: "engineFailure", detail: null });
    setRecord({ absPath: null, failure: null, notCreated: false, holding: false });
    render(<PlayView />);

    expect(screen.queryByText("作成しています…")).toBeNull();
    expect(screen.getByText("棋譜を作成する前に終わったので、作成していません")).toBeTruthy();
  });

  test("手を棋譜に組めなかったときは、書き直すと言わない", () => {
    state.view = live();
    setRecord({
      ...RECORD!,
      failure: "対局の手（3c3d）を棋譜に書けませんでした。",
      rewrites: false,
    });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toContain("この後の手は棋譜に書きません");
    expect(screen.getByRole("alert").textContent).not.toContain("書き直します");
  });

  test("書けなかっただけなら、次の手で書き直すと言う", () => {
    state.view = live();
    setRecord({ ...RECORD!, failure: "フォルダがありません", rewrites: true });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toContain("次の手で、抜けた手から書き直します");
  });
});

/** ようこそ画面から始めたとき、ドックが無いので対局の姿をここに出す */
describe("ようこそ画面の上の対局の姿", () => {
  test("始めている間・始められなかった・作成できずに中断した、の3つだけ出す", () => {
    const shown = (view: GameSessionView, record: RecordStub = null) => {
      state.view = view;
      setRecord(record);
      const { container, unmount } = render(<PlayNotice />);
      const has = container.innerHTML !== "";
      unmount();
      return has;
    };

    expect(shown({ kind: "starting" })).toBe(true);
    expect(shown({ kind: "failed", message: "x" })).toBe(true);
    expect(
      shown(over({ winner: null, reason: "aborted", detail: null }), {
        absPath: null,
        failure: "x",
        notCreated: true,
        holding: false,
      }),
    ).toBe(true);
    expect(shown({ kind: "idle", eventsUnavailable: null })).toBe(false);
    expect(shown(live(), RECORD)).toBe(false);
    expect(shown(over({ winner: "black", reason: "resign", detail: null }), RECORD)).toBe(false);
  });
});

describe("対局のタブの操作列", () => {
  const buttons = () => ({
    pov: screen.getByTitle("後手視点にする") as HTMLButtonElement,
    resign: screen.getAllByRole("button")[1] as HTMLButtonElement,
    abort: screen.getAllByRole("button")[2] as HTMLButtonElement,
  });

  test("終わった対局と、対局が無いときは出さない", () => {
    state.view = over({ winner: null, reason: "aborted", detail: null });
    const { container } = render(<PlayControls />);
    expect(container.innerHTML).toBe("");
  });

  test("V0 で押せるのは向きだけ", () => {
    state.view = { kind: "starting" };
    render(<PlayControls />);

    const { pov, resign, abort } = buttons();
    expect([pov.disabled, resign.disabled, abort.disabled]).toEqual([false, true, true]);
  });

  test("人の手番で投了すると、その側で投げる", () => {
    state.view = live();
    render(<PlayControls />);

    fireEvent.click(buttons().resign);
    expect(spies.resign).toHaveBeenCalledWith("black");
  });

  /** AC-P38 */
  test("エンジン同士は投了できず、中断はできる", () => {
    state.view = live({ humanSides: [] });
    render(<PlayControls />);

    const { resign, abort } = buttons();
    expect(resign.disabled).toBe(true);
    expect(resign.title).toBe("エンジン同士の対局では投了できません");
    fireEvent.click(abort);
    expect(spies.abort).toHaveBeenCalledTimes(1);
  });
});

describe("終局のモーダル", () => {
  /** 結果の表。見出しと値の組を、表の並び（先手が先）で読む */
  const table = () =>
    [...document.querySelectorAll(".game-over__table > div")].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    );

  test("結果を表にする。勝った側を先手・後手で書き、対局者ごとに勝ち負けを添える", () => {
    state.view = over({ winner: "white", reason: "resign", detail: null });
    setRecord(RECORD);
    render(<GameOverModal />);

    expect(screen.getByText("対局が終了しました")).toBeTruthy();
    expect(screen.getByText("☖後手の勝ち")).toBeTruthy();
    expect(table()).toEqual([
      ["理由", "投了"],
      ["手数", "2手"],
      ["☗先手", "あなた負け"],
      ["☖後手", "YaneuraOu勝ち"],
    ]);
  });

  test("アプリが何をしたか（棋譜に書いたこと）は書かない", () => {
    state.view = over({ winner: "white", reason: "resign", detail: null });
    setRecord(RECORD);
    render(<GameOverModal />);

    expect(screen.getByRole("dialog").textContent).not.toMatch(/書きました|書き/);
  });

  test("中断の回は勝敗なしとし、対局者に勝ち負けを添えない", () => {
    state.view = over({ winner: null, reason: "aborted", detail: null });
    setRecord(RECORD);
    render(<GameOverModal />);

    expect(screen.getByText("対局が終了しました")).toBeTruthy();
    expect(screen.getByText("勝敗なし")).toBeTruthy();
    expect(table().slice(2)).toEqual([
      ["☗先手", "あなた"],
      ["☖後手", "YaneuraOu"],
    ]);
  });

  test("棋譜を作成する前に終わった回は、棋譜が無いことだけを言う", () => {
    state.view = over({ winner: "black", reason: "engineFailure", detail: null });
    setRecord({ ...RECORD, absPath: null });
    render(<GameOverModal />);

    expect(
      screen.getByText("棋譜を作成する前に終わったので、棋譜は作成していません。"),
    ).toBeTruthy();
  });

  /** AC-P19 */
  test("棋譜を作成できずに中断した回は出さない", () => {
    state.view = over({ winner: null, reason: "aborted", detail: null });
    setRecord({ absPath: null, failure: "x", notCreated: true, holding: false });
    render(<GameOverModal />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("閉じた対局は出し直さず、次の対局の終局は出す", () => {
    state.view = over({ winner: "black", reason: "timeout", detail: null });
    setRecord(RECORD);
    const view = render(<GameOverModal />);

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    state.view = over(
      { winner: "black", reason: "timeout", detail: null },
      {
        gameId: "g2" as GameId,
      },
    );
    view.rerender(<GameOverModal />);
    expect(screen.getByText("対局が終了しました")).toBeTruthy();
  });
});
