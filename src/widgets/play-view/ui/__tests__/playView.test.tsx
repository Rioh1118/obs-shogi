// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ALREADY_OVER,
  type ClocksView,
  type GameId,
  type GameSessionView,
} from "@/entities/game-session";
import { Ok } from "@/shared/lib/result";

const GAME_ID = "g1" as GameId;
const CLOCKS: ClocksView = {
  black: { mainMs: 60_000, byoyomiMs: 30_000 },
  white: { mainMs: 60_000, byoyomiMs: 30_000 },
  running: null,
};

type RecordStub = {
  absPath: string | null;
  failure: string | null;
  rewrites?: boolean;
  creating?: boolean;
  createFailure?: string | null;
  undiscardedPath?: string | null;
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
  notify: vi.fn(),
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
    useRecordOnBoard: () => ({
      onBoard: !state.elsewhere,
      elsewhere: state.elsewhere,
      openRecord: spies.openRecord,
    }),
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

vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({ notify: spies.notify })) as unknown as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { default: PlayView } = await import("@/widgets/play-view/ui/PlayView");
const { default: PlayActions } = await import("@/widgets/play-view/ui/PlayActions");
const { default: GameOverModal } = await import("@/widgets/play-view/ui/GameOverModal");
const { default: PlayNotice } = await import("@/widgets/play-view/ui/PlayNotice");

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
  holding: true,
};

const CREATING: RecordStub = { absPath: null, failure: null, creating: true, holding: true };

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
  test("V0: 始めている間は、準備していることと、時間のかかる訳と、その後にすることを言う", () => {
    state.view = { kind: "starting" };
    render(<PlayView />);

    expect(screen.getByRole("status").textContent).toBe("対局を準備中…");
    expect(
      screen.getByText(
        "評価関数や定跡の読み込みに数十秒かかることがあります。始まりきると時計が動き出します。",
      ),
    ).toBeTruthy();
  });

  test("対局が無いときは、そのことだけを言う。知らせを受け取れなければ、始められない訳を添える", () => {
    const { rerender } = render(<PlayView />);
    expect(screen.getByText("対局していません")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    state.view = { kind: "idle", eventsUnavailable: "listen failed" };
    rerender(<PlayView />);
    expect(screen.getByRole("alert").textContent).toContain("listen failed");
  });

  test("V0: 棋譜を作っている間も、進行より先に「対局を準備中…」を出す", () => {
    setRecord(CREATING);
    render(<PlayView />);

    expect(screen.getByRole("status").textContent).toBe("対局を準備中…");
  });

  test("V4: 作った棋譜を消せなかったら、棋譜を作成していないとは言わず、そのパスを出す", () => {
    state.view = { kind: "failed", message: "エンジンが起動しない" };
    setRecord({ absPath: null, failure: null, holding: false, undiscardedPath: "/ws/対局/a.kif" });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toBe(
      "対局を始められませんでした（エンジンが起動しない）。作成した棋譜を削除できませんでした（/ws/対局/a.kif）。",
    );
  });

  test("V4: 始められなかった理由と、棋譜を作成していないことと、やり直す", () => {
    state.view = { kind: "failed", message: "エンジンが起動しない" };
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toBe(
      "対局を始められませんでした（エンジンが起動しない）。棋譜は作成していません。",
    );
    fireEvent.click(screen.getByRole("button", { name: "やり直す" }));
    expect(spies.openModal).toHaveBeenCalledWith("game-start");
  });

  test("V4: 棋譜を作れなかったら、進行が始まっていなくても理由とやり直すを出す", () => {
    setRecord({ absPath: null, failure: null, holding: false, createFailure: "書き込めません" });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toBe(
      "対局を始められませんでした（書き込めません）。棋譜は作成していません。",
    );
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

  test("V1: 裁定を待たず、盤が記録先を開いていて、失敗が無ければ、帯も「裁定中」も出さない", () => {
    state.view = live();
    setRecord(RECORD);
    const { container } = render(<PlayView />);

    expect(screen.queryByText("裁定中")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "記録先を開く" })).toBeNull();
    expect(screen.getByTitle("YaneuraOu").textContent).toBe("YaneuraOu");
    expect(container.querySelector(".play-view__players--noKind")).toBeNull();
  });

  test.each([
    ["V1", live({ rulingFailure: "judge crashed" })],
    [
      "V3",
      over({ winner: null, reason: "aborted", detail: null }, { rulingFailure: "judge crashed" }),
    ],
  ])("%s: 裁定を返せなかった理由と、記録先に書けなかった理由を、別々の帯に出す", (_, view) => {
    state.view = view;
    setRecord({ ...RECORD!, failure: "フォルダがありません" });
    render(<PlayView />);

    const bands = screen.getAllByRole("alert").map((band) => band.textContent);
    expect(bands).toHaveLength(2);
    expect(bands.join()).toContain("アプリが裁定を返せませんでした（judge crashed）");
    expect(bands.join()).toContain("記録先の棋譜に書けませんでした（フォルダがありません）");
  });

  test("V1: 記録先に書けなかったら帯を出し、作れなかった理由とは混ぜない", () => {
    state.view = live();
    setRecord({ ...RECORD!, failure: "フォルダがありません" });
    render(<PlayView />);

    expect(screen.getByRole("alert").textContent).toContain(
      "記録先の棋譜に書けませんでした（フォルダがありません）",
    );
  });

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
    const { container } = render(<PlayView />);

    expect(screen.getByText("☖後手の勝ち")).toBeTruthy();
    expect(screen.getByText("投了 ／ 2手")).toBeTruthy();
    expect(container.querySelector(".play-view__players--noKind")).not.toBeNull();
    expect(container.querySelector(".play-view__kind")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "エンジンを終了できませんでした（応答なし）",
    );
  });
});

describe("記録先の行と帯の言い分け", () => {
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

describe("ようこそ画面の上の対局の姿", () => {
  test("棋譜を作っている間・始めている間・始められなかった、だけ出す", () => {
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
    expect(shown({ kind: "idle", eventsUnavailable: null }, CREATING)).toBe(true);
    expect(
      shown(
        { kind: "idle", eventsUnavailable: null },
        { absPath: null, failure: null, holding: false, createFailure: "x" },
      ),
    ).toBe(true);
    expect(shown({ kind: "idle", eventsUnavailable: null })).toBe(false);
    expect(shown(live(), RECORD)).toBe(false);
    expect(shown(over({ winner: "black", reason: "resign", detail: null }), RECORD)).toBe(false);
  });
});

describe("対局の記号", () => {
  const buttons = () => ({
    resign: screen.getAllByRole("button")[0] as HTMLButtonElement,
    abort: screen.getAllByRole("button")[1] as HTMLButtonElement,
  });

  test("終わった対局と、対局が無いときは出さない", () => {
    state.view = over({ winner: null, reason: "aborted", detail: null });
    const { container } = render(<PlayActions />);
    expect(container.innerHTML).toBe("");
  });

  test("出すのは投了と中断だけで、向きは持たない", () => {
    state.view = live();
    render(<PlayActions />);

    expect(screen.getAllByRole("button").map((b) => b.title)).toEqual([
      "投了する",
      "対局を中断する（勝敗は付きません）",
    ]);
  });

  test("V0 ではどちらも押せない", () => {
    state.view = { kind: "starting" };
    render(<PlayActions />);

    const { resign, abort } = buttons();
    expect([resign.disabled, abort.disabled]).toEqual([true, true]);
    expect(resign.title).toBe("始まりきってから投了できます");
  });

  test("人の手番で投了すると、その側で投げる", () => {
    state.view = live();
    render(<PlayActions />);

    fireEvent.click(buttons().resign);
    expect(spies.resign).toHaveBeenCalledWith("black");
  });

  test("エンジン同士は投了できず、中断はできる", () => {
    state.view = live({ humanSides: [] });
    render(<PlayActions />);

    const { resign, abort } = buttons();
    expect(resign.disabled).toBe(true);
    expect(resign.title).toBe("エンジン同士の対局では投了できません");
    fireEvent.click(abort);
    expect(spies.abort).toHaveBeenCalledTimes(1);
  });

  test("断られたら、理由を通知で出し、記号を押せる姿に戻す", async () => {
    state.view = live();
    spies.abort.mockResolvedValueOnce({ success: false, error: "unknown game: g1" });
    render(<PlayActions />);

    fireEvent.click(buttons().abort);
    expect(buttons().abort.disabled).toBe(true);
    expect(buttons().resign.disabled).toBe(true);
    expect(screen.getByRole("group").getAttribute("aria-busy")).toBe("true");
    await screen.findByRole("group", { busy: false });

    expect(spies.notify).toHaveBeenCalledWith({
      presentation: "toast",
      tier: "warning",
      title: "中断できませんでした",
      body: "unknown game: g1",
    });
    expect(buttons().abort.disabled).toBe(false);
  });

  test("終局と競って断られたときは、知らせない（F-28）", async () => {
    state.view = live();
    spies.abort.mockResolvedValueOnce({ success: false, error: ALREADY_OVER });
    render(<PlayActions />);

    fireEvent.click(buttons().abort);
    await screen.findByRole("group", { busy: false });

    expect(spies.notify).not.toHaveBeenCalled();
  });

  test("通ったら、何も知らせない", async () => {
    state.view = live();
    spies.abort.mockResolvedValueOnce(Ok(undefined));
    render(<PlayActions />);

    fireEvent.click(buttons().abort);
    await screen.findByRole("group", { busy: false });

    expect(spies.notify).not.toHaveBeenCalled();
  });
});

describe("終局のモーダル", () => {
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

  test("勝った側の「勝ち」だけを強く出し、名前が空の対局者には名前の欄を置かない", () => {
    state.view = over({ winner: "white", reason: "resign", detail: null }, { blackName: "" });
    setRecord(RECORD);
    render(<GameOverModal />);

    const strong = [...document.querySelectorAll(".game-over__outcome--win")];
    expect(strong.map((cell) => cell.textContent)).toEqual(["勝ち"]);
    const names = [...document.querySelectorAll(".game-over__name")];
    expect(names.map((cell) => cell.textContent)).toEqual(["YaneuraOu"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("裁定を返せなかった理由と、記録先に書けなかった理由を添える", () => {
    state.view = over(
      { winner: null, reason: "aborted", detail: null },
      { rulingFailure: "judge crashed" },
    );
    setRecord({ ...RECORD!, failure: "フォルダがありません" });
    render(<GameOverModal />);

    expect(screen.getAllByRole("alert").map((band) => band.textContent)).toEqual([
      "アプリが裁定を返せませんでした（judge crashed）",
      "記録先の棋譜に書けていない手があります（フォルダがありません）",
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
