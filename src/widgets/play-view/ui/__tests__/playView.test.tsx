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
  modal: undefined as string | undefined,
  layout: "standard" as "standard" | "wide-board",
}));
const spies = vi.hoisted(() => ({
  resign: vi.fn(),
  abort: vi.fn(),
  openModal: vi.fn(),
  updateParams: vi.fn(),
  closeModal: vi.fn(),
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

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = { ...actual, useWorkspaceLayout: () => state.layout };
  return mocked satisfies typeof import("@/entities/app-config");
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
      updateParams: spies.updateParams,
      closeModal: spies.closeModal,
      params: { modal: state.modal },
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
const { useShowResultOnGameOver } =
  await import("@/widgets/play-view/model/useShowResultOnGameOver");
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

  test("V1: 手数、手番の対局者、相手、裁定中、記録先", () => {
    state.view = live({ awaitingRuling: true });
    setRecord(RECORD);
    render(<PlayView />);

    expect(screen.getByRole("heading").textContent).toBe("2手目 ☗あなた（人）の手番です");
    expect(screen.getByText("相手").parentElement?.textContent).toBe("相手☖YaneuraOu（エンジン）");
    expect(screen.getByText("裁定中")).toBeTruthy();
    expect(screen.getByText("/対局/a.kif")).toBeTruthy();
  });

  test("V1: 裁定を待たず、盤が記録先を開いていて、失敗が無ければ、失敗の文も「裁定中」も出さない", () => {
    state.view = live({ toMove: "white", blackName: "" });
    setRecord(RECORD);
    render(<PlayView />);

    expect(screen.getByRole("heading").textContent).toBe("2手目 ☖YaneuraOu（エンジン）の手番です");
    expect(screen.getByText("相手").parentElement?.textContent).toBe("相手☗先手（人）");
    expect(screen.queryByText("裁定中")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "記録先を開く" })).toBeNull();
  });

  test("V1: どちらの手番でも、裁定中でも、手数の桁が増えても、同じ2人の文の大きさを確保する", () => {
    const reserved = (overrides: Parameters<typeof live>[0]) => {
      state.view = live(overrides);
      const { container, unmount } = render(<PlayView />);
      const texts = [".play-view__turn", ".play-view__opponent"].map((selector) => ({
        ...container.querySelector<HTMLElement>(selector)!.dataset,
      }));
      unmount();
      return texts;
    };

    const black = reserved({ toMove: "black" });
    expect(black).toEqual([
      {
        black: "000手目　☗あなた（人）の手番です　裁定中",
        white: "000手目　☖YaneuraOu（エンジン）の手番です　裁定中",
      },
      { black: "☗あなた（人）", white: "☖YaneuraOu（エンジン）" },
    ]);
    expect(reserved({ toMove: "white" })).toEqual(black);
    expect(reserved({ toMove: "white", awaitingRuling: true })).toEqual(black);
    expect(reserved({ toMove: "white", usiMoves: Array(100).fill("7g7f") })).toEqual(black);
  });

  test("V1: 裁定を返せなかった理由と、記録先に書けなかった理由を、別々の文で出す", () => {
    state.view = live({ rulingFailure: "judge crashed" });
    setRecord({ ...RECORD!, failure: "フォルダがありません", rewrites: true });
    render(<PlayView />);

    expect(screen.getAllByRole("alert").map((problem) => problem.textContent)).toEqual([
      "記録先の棋譜に書けませんでした（フォルダがありません）。次の手で、抜けた手から書き直します。",
      "アプリが裁定を返せませんでした（judge crashed）",
    ]);
  });

  test("V1: 記録先に書けなかったら理由を出し、作れなかった理由とは混ぜない", () => {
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

    expect(screen.getByRole("status").textContent).toContain("対局の手は記録先に書き続けます。");
    fireEvent.click(screen.getByRole("button", { name: "記録先を開く" }));
    expect(spies.openRecord).toHaveBeenCalledTimes(1);
  });

  test("V3: 勝敗と、手数と理由の文と、記録先", () => {
    state.view = over({ winner: "white", reason: "resign", detail: null });
    setRecord(RECORD);
    render(<PlayView />);

    expect(screen.getByRole("status").textContent).toBe(
      "対局が終了しました☖YaneuraOuの勝ち2手で☗あなたが投了",
    );
    expect(screen.getByText("/対局/a.kif")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("終局の処理をしています")).toBeNull();
  });

  test("V3: 書けていない手、裁定の失敗、エンジンの終了の失敗を、別々の文で出す。書き直すとは言わない", () => {
    state.view = over(
      { winner: null, reason: "aborted", detail: null },
      { rulingFailure: "judge crashed", engineClosed: false, closeFailure: "応答なし" },
    );
    setRecord({ ...RECORD!, failure: "フォルダがありません", rewrites: true });
    render(<PlayView />);

    expect(screen.getByText("対局が終了しました")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe("勝敗なし");
    expect(screen.getAllByRole("alert").map((problem) => problem.textContent)).toEqual([
      "記録先の棋譜に書けていない手があります（フォルダがありません）",
      "アプリが裁定を返せませんでした（judge crashed）",
      "エンジンを終了できませんでした（応答なし）。次の対局を始めるときに、もう一度終了します。",
    ]);
    expect(screen.queryByText("終局の処理をしています")).toBeNull();
  });

  test("V3: 盤が別の棋譜を開いていたら、記録先を開くボタンを出し、書き続けるとは言わない", () => {
    state.view = over({ winner: "black", reason: "resign", detail: null });
    setRecord(RECORD);
    state.elsewhere = true;
    const { container } = render(<PlayView />);

    expect(screen.getByRole("button", { name: "記録先を開く" })).toBeTruthy();
    expect(container.textContent).not.toContain("書き続けます");
  });

  test("V3: エンジンの終了を待つ間は、結果と、処理をしていることを出す", () => {
    state.view = over(
      { winner: "black", reason: "timeout", detail: null },
      { engineClosed: false },
    );
    render(<PlayView />);

    expect(screen.getByText("☗あなたの勝ち")).toBeTruthy();
    expect(screen.getByText("終局の処理をしています")).toBeTruthy();
  });

  test("V3: 結果を閉じた対局は、ようこそ画面にも出し直さず、次の対局の結果は出す", () => {
    const ended = (gameId: string) =>
      over({ winner: "black", reason: "timeout", detail: null }, { gameId: gameId as GameId });
    state.view = ended("closed-1");
    const { rerender } = render(<PlayView />);

    fireEvent.click(screen.getByRole("button", { name: "結果を閉じる" }));
    expect(screen.getByText("対局していません")).toBeTruthy();
    rerender(<PlayNotice />);
    expect(screen.queryByRole("status")).toBeNull();

    state.view = ended("closed-2");
    rerender(<PlayView />);
    expect(screen.getByText("☗あなたの勝ち")).toBeTruthy();
  });
});

describe("終局した時の、対局のタブの表示", () => {
  function Host() {
    useShowResultOnGameOver();
    return null;
  }

  test("終局した時に1回だけ切り替え、次の対局の終局でも切り替える", () => {
    const ended = (gameId: string) =>
      over({ winner: "black", reason: "resign", detail: null }, { gameId: gameId as GameId });
    state.view = live();
    const { rerender } = render(<Host />);
    expect(spies.updateParams).not.toHaveBeenCalled();

    state.view = ended("g1");
    rerender(<Host />);
    state.view = { ...ended("g1"), engineClosed: true } as GameSessionView;
    rerender(<Host />);
    expect(spies.updateParams.mock.calls).toEqual([[{ dock: "play" }]]);

    state.view = live();
    rerender(<Host />);
    state.view = ended("g2");
    rerender(<Host />);
    expect(spies.updateParams).toHaveBeenCalledTimes(2);
  });

  const endWith = (layout: "standard" | "wide-board", modal: string | undefined) => {
    state.layout = layout;
    state.modal = modal;
    state.view = over({ winner: "black", reason: "resign", detail: null });
    render(<Host />);
    state.layout = "standard";
    state.modal = undefined;
  };

  test.each([
    ["standard", undefined],
    ["wide-board", undefined],
    ["standard", "position-search"],
    ["standard", "study-position-save"],
  ] as const)("ドックが見える場合（%s、%s）は、通知しない", (layout, modal) => {
    endWith(layout, modal);

    expect(spies.updateParams).toHaveBeenCalledExactlyOnceWith({ dock: "play" });
    expect(spies.notify).not.toHaveBeenCalled();
  });

  test("局面検索のパネルがドックを隠している場合は、パネルを閉じて結果を表示する", () => {
    endWith("wide-board", "position-search");

    expect(spies.closeModal).toHaveBeenCalledExactlyOnceWith({
      skipReturn: true,
      also: { dock: "play" },
    });
    expect(spies.updateParams).not.toHaveBeenCalled();
  });

  test.each([
    ["wide-board", "study-position-save"],
    ["standard", "settings"],
  ] as const)("入力を失う可能性がある画面（%s、%s）は閉じないで、通知する", (layout, modal) => {
    endWith(layout, modal);

    expect(spies.closeModal).not.toHaveBeenCalled();
    expect(spies.notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: "対局が終了しました" }),
    );
  });
});

describe("記録先に書けなかった理由の言い分け", () => {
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
  test("棋譜を作っている間・始めている間・始められなかった・終局した、だけ出す", () => {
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
    expect(shown(over({ winner: "black", reason: "resign", detail: null }), RECORD)).toBe(true);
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
