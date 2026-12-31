// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import type { EngineStatus } from "@/entities/analysis";
import type { EnginePhaseState } from "@/entities/engine";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";

const keyed = (text: string) => new RegExp(`^${text}(（.+）)?$`);

const analysis = {
  state: { isAnalyzing: false, starting: false, stopping: false },
  startAnalysis: vi.fn(async () => {}),
  stopAnalysis: vi.fn(async () => {}),
};
const engineIn = (state: EnginePhaseState): EnginePhaseState => state;
const engine = {
  state: engineIn({ phase: "ready" }),
  initialize: vi.fn(async () => {}),
  cancelStart: vi.fn(),
  presetIncomplete: false,
  slowStart: false,
};
const game = { view: { currentSfen: "P1" as string | null }, changedInTrial: false };
const status = { value: "standing-by" as EngineStatus };
const bookmarked = { value: false };
const mate = { availability: "unset" as "unset" | "ready" };

const config = { current: null as Record<string, unknown> | null };
const session = vi.hoisted(() => ({ kind: "idle" }));
vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({ view: session })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});
vi.mock("@/entities/app-config/model/useAppConfig", () => {
  const mocked = {
    useAppConfig: (() => ({
      config: config.current,
    })) as unknown as typeof import("@/entities/app-config/model/useAppConfig").useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config/model/useAppConfig");
});
vi.mock("@/entities/mate-search/model/useMateSearch", () => {
  const mocked = {
    useMateSearch: () => ({
      state: { phase: "closed" as const },
      ownsTable: false,
      availability: mate.availability,
      toggle: async () => {},
      dismiss: () => {},
    }),
  };
  return mocked satisfies typeof import("@/entities/mate-search/model/useMateSearch");
});
vi.mock("@/entities/analysis", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/analysis")>();
  const mocked = {
    ...actual,
    useAnalysis: (() => analysis) as unknown as typeof actual.useAnalysis,
    useAnalysisStatus: (() => analysis) as unknown as typeof actual.useAnalysisStatus,
  };
  return mocked satisfies typeof import("@/entities/analysis");
});
vi.mock("@/entities/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/engine")>();
  const mocked = {
    ...actual,
    useEngine: (() => engine) as unknown as typeof actual.useEngine,
  };
  return mocked satisfies typeof import("@/entities/engine");
});
vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    useGame: (() => game) as unknown as typeof actual.useGame,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: game.changedInTrial }),
  };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/widgets/analysis-pane/model/useEngineStatus", () => {
  const mocked = { useEngineStatus: () => status.value };
  return mocked satisfies typeof import("@/widgets/analysis-pane/model/useEngineStatus");
});
vi.mock("@/entities/study-positions/model/useStudyPositions", () => {
  const mocked = {
    useStudyPositions: (() => ({
      findBySfen: (sfen: string | null) => (bookmarked.value && sfen ? { sfen } : null),
    })) as unknown as typeof import("@/entities/study-positions/model/useStudyPositions").useStudyPositions,
  };
  return mocked satisfies typeof import("@/entities/study-positions/model/useStudyPositions");
});

const { default: AnalysisControls } = await import("@/widgets/analysis-pane/ui/AnalysisControls");

function mount(search = "") {
  const seen = { search: "" };

  function LocationProbe() {
    seen.search = useLocation().search;
    return <></>;
  }

  const { container } = render(
    <MemoryRouter initialEntries={[`/app${search}`]}>
      <AnalysisControls />
      <LocationProbe />
    </MemoryRouter>,
  );

  return { container, params: () => new URLSearchParams(seen.search) };
}

async function press(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

beforeEach(() => {
  config.current = null;
  session.kind = "idle";
  analysis.state = { isAnalyzing: false, starting: false, stopping: false };
  analysis.startAnalysis.mockClear();
  analysis.stopAnalysis.mockClear();
  engine.state = { phase: "ready" };
  engine.initialize.mockClear();
  engine.cancelStart.mockClear();
  engine.slowStart = false;
  engine.presetIncomplete = false;
  game.view.currentSfen = "P1";
  game.changedInTrial = false;
  status.value = "standing-by";
  bookmarked.value = false;
  mate.availability = "unset";
});

afterEach(cleanup);

describe("定跡の手だけを出している間の語", () => {
  const bookOnly = [{ rank: 1, pv_line: ["7g7f"], depth: 40, nodes: 0, from_book: true }];

  test("盤の局面の候補手が全部定跡の手なら、検討中と言わない", () => {
    status.value = "analyzing";
    Object.assign(analysis.state, { isAnalyzing: true, analyzedSfen: "P1", candidates: bookOnly });
    const { container } = mount();

    expect(container.querySelector(".analysis-controls__status")?.textContent).toBe("定跡手");
  });

  test("別の局面の候補手が定跡の手でも、盤の局面を読んでいる間は検討中", () => {
    status.value = "analyzing";
    Object.assign(analysis.state, { isAnalyzing: true, analyzedSfen: "P0", candidates: bookOnly });
    const { container } = mount();

    expect(container.querySelector(".analysis-controls__status-text")?.textContent).toBe("検討中");
  });
});

describe("▶ と ■", () => {
  test("検討していなければ、押すと検討を始める", async () => {
    mount();

    await press(screen.getByTitle(keyed("検討を開始")));

    expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);
    expect(analysis.stopAnalysis).not.toHaveBeenCalled();
  });

  test.each([
    ["対局していない", "idle", "?dock=play", "analysis"],
    ["終局した", "over", "?dock=play", "analysis"],
    ["対局中", "live", "?dock=play", "play"],
    ["別のタブを表示している", "idle", "?dock=comment", "comment"],
  ])("%s 間に検討を始めた後のタブ", async (_, kind, search, dock) => {
    session.kind = kind;
    const { params } = mount(search);

    await press(screen.getByTitle(keyed("検討を開始")));

    expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);
    expect(params().get("dock")).toBe(dock);
  });

  test("検討中に押すと中断する", async () => {
    analysis.state.isAnalyzing = true;
    status.value = "analyzing";
    mount();

    await press(screen.getByTitle(keyed("検討を中断")));

    expect(analysis.stopAnalysis).toHaveBeenCalledTimes(1);
    expect(analysis.startAnalysis).not.toHaveBeenCalled();
  });

  test("起動を待って読み始める前に押しても、中断する", async () => {
    analysis.state.starting = true;
    status.value = "starting";
    mount();

    await press(screen.getByTitle(keyed("検討を中断")));

    expect(analysis.stopAnalysis).toHaveBeenCalledTimes(1);
    expect(analysis.startAnalysis).not.toHaveBeenCalled();
  });

  test("中断を頼んだ後は押せない", () => {
    analysis.state = { isAnalyzing: true, starting: false, stopping: true };
    status.value = "analyzing";
    mount();

    expect((screen.getByTitle(keyed("検討を中断")) as HTMLButtonElement).disabled).toBe(true);
  });

  test("始めるのが断られても、操作列は落ちない", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    analysis.startAnalysis.mockRejectedValueOnce(new Error("refused"));
    mount();

    await press(screen.getByTitle(keyed("検討を開始")));

    expect(screen.getByTitle(keyed("検討を開始"))).toBeTruthy();
    error.mockRestore();
  });

  test("エンジンが終わったら、再起動のボタンが起こし直す", async () => {
    status.value = "exited";
    mount();

    await press(screen.getByRole("button", { name: "再起動" }));

    expect(engine.initialize).toHaveBeenCalledTimes(1);
  });

  test("起動が長引いたら、起動を中止のボタンが起動を取り消す", async () => {
    status.value = "starting";
    engine.slowStart = true;
    mount();

    await press(screen.getByRole("button", { name: "起動を中止" }));

    expect(engine.cancelStart).toHaveBeenCalledTimes(1);
  });
});

describe("次の一手の置き場所", () => {
  const order = (container: HTMLElement) =>
    [...container.querySelectorAll(".analysis-controls__group button")].map(
      (button) => button.getAttribute("title")?.replace(/（.+）$/, "") ?? button.textContent,
    );

  test("検討を開始するボタンは、詰み探索の前に出る", () => {
    const { container } = mount();

    expect(order(container)[0]).toBe("検討を開始");
  });

  test("語のボタンは、操作の左端に1つだけ出る", () => {
    status.value = "exited";
    const { container } = mount();

    expect(order(container)[0]).toBe("再起動");
    expect(order(container).filter((name) => name === "再起動")).toHaveLength(1);
    expect(screen.getByTitle(keyed("後手視点にする"))).toBeTruthy();
  });
});

describe("起動の失敗のボタン", () => {
  test("同じ設定で直る見込みの無い失敗では、設定を開くボタンが設定のエンジンのタブを開く", async () => {
    engine.state = {
      phase: "error",
      error: { kind: "invalidValue", message: "boom", lastOutput: null, evalType: null },
    };
    status.value = "failed";
    const { params } = mount();

    expect(screen.queryByRole("button", { name: "もう一度起動" })).toBeNull();
    await press(screen.getAllByRole("button", { name: "設定を開く" })[0]);

    expect(params().get("tab")).toBe("engine");
  });

  test("プリセットの設定が足りなければ、語を押して理由を読める", () => {
    engine.presetIncomplete = true;
    status.value = "failed";
    mount();

    expect(screen.getByRole("button", { name: "起動失敗" })).toBeTruthy();
  });
});

describe("盤を広くする配置", () => {
  test("検討の操作だけを出し、詰み探索と局面の道具は出さない", () => {
    config.current = { workspace_layout: "wide-board" };
    mount();

    expect(screen.getByTitle(keyed("検討を開始"))).toBeTruthy();
    expect(screen.queryByTitle(/詰み探索/)).toBeNull();
    expect(screen.queryByTitle(keyed("局面検索"))).toBeNull();
    expect(screen.queryByTitle(keyed("後手視点にする"))).toBeNull();
  });
});

describe("局面の道具と設定", () => {
  test.each([
    ["局面検索", "position-search"],
    ["局面を保存", "study-position-save"],
  ])("%s を押すと modal=%s を開く", async (title, modal) => {
    const { params } = mount();

    await press(screen.getByTitle(keyed(title)));

    expect(params().get("modal")).toBe(modal);
  });

  test("局面が無ければ、局面の道具は押せない", () => {
    game.view.currentSfen = null;
    mount();

    for (const title of ["局面検索", "局面を保存"]) {
      expect((screen.getByTitle(keyed(title)) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByTitle(keyed("検討を開始")) as HTMLButtonElement).disabled).toBe(true);
  });

  test("保存済みの局面では、課題局面の編集として押せる", () => {
    bookmarked.value = true;
    mount();

    expect(screen.getByTitle(keyed("課題局面を編集")).getAttribute("aria-pressed")).toBe("true");
  });

  test.each([
    [false, "局面を保存"],
    [true, "課題局面を編集"],
  ])("保存済みが %s の局面でも、ボタンに「課題局面を編集」の幅を確保する", (saved, title) => {
    bookmarked.value = saved;
    mount();

    const label = screen.getByText(title);
    expect(label.dataset.widest).toBe("課題局面を編集");
    expect(screen.getByTitle(keyed(title)).textContent).toBe(title);
  });

  test("向きのボタンは盤を後手視点にし、もう一度押すと戻す", async () => {
    const { params } = mount();

    await press(screen.getByTitle(keyed("後手視点にする")));
    expect(params().get("pov")).toBe("gote");
    expect(screen.getByTitle(keyed("先手視点に戻す")).getAttribute("aria-pressed")).toBe("true");

    await press(screen.getByTitle(keyed("先手視点に戻す")));
    expect(params().get("pov")).toBeNull();
  });
});

describe("語を押して出す文", () => {
  test("起動の失敗では、失敗が持つ出力を添える", async () => {
    engine.state = {
      phase: "error",
      error: {
        kind: "spawnFailed",
        message: "boom",
        lastOutput: "stderr: from error",
        evalType: null,
      },
    };
    status.value = "failed";
    mount();

    await press(screen.getByRole("button", { name: "起動失敗" }));

    expect(screen.getByText("stderr: from error")).toBeTruthy();
  });

  test("終了では、エンジンの最後の出力を添える", async () => {
    engine.state = { phase: "exited", lastOutput: "stderr: from engine" };
    status.value = "exited";
    mount();

    await press(screen.getByRole("button", { name: "エンジン終了" }));

    expect(screen.getByText("stderr: from engine")).toBeTruthy();
  });

  test("文の設定のボタンは、エンジンのタブで設定を開く", async () => {
    engine.state = { phase: "exited", lastOutput: null };
    status.value = "exited";
    const { params } = mount();

    await press(screen.getByRole("button", { name: "エンジン終了" }));
    await press(screen.getByRole("button", { name: "設定を開く" }));

    expect(params().get("modal")).toBe("settings");
    expect(params().get("tab")).toBe("engine");
  });
});

describe("ボタンの説明のキー（AC-K35）", () => {
  afterEach(() => forgetKeybindingsFile());

  test("既定のキーを出し、ファイルで足したキーに替わる。外した操作は文言だけ", async () => {
    mount();
    expect(screen.getByTitle(keyed("後手視点にする")).title).toBe("後手視点にする（Ctrl+T）");

    await act(async () => {
      adoptKeybindingsFile({
        stage: "read",
        version: 1,
        entries: [
          { command: "board.togglePov", key: "mod+j" },
          { command: "-analysis.toggle", key: "mod+r" },
        ],
      });
    });
    expect(screen.getByTitle(keyed("後手視点にする")).title).toBe("後手視点にする（Ctrl+J）");
    expect(screen.getByTitle(keyed("検討を開始")).title).toBe("検討を開始");
  });
});

describe("検討盤の局面が反則の場合", () => {
  test("状態の語の代わりに理由を出し、検討と詰み探索を始められない", () => {
    const isDisabled = (title: string) =>
      (screen.getByTitle(keyed(title)) as HTMLButtonElement).disabled;
    mate.availability = "ready";
    mount();
    expect([isDisabled("検討を開始"), isDisabled("詰み探索")]).toEqual([false, false]);
    cleanup();

    game.view.currentSfen = "4k4/9/9/9/9/4P4/4P4/9/4K4 b - 1";
    game.changedInTrial = true;
    const { container } = mount();

    const text = container.querySelector(".analysis-controls__status-text");
    expect(text?.textContent).toContain("二歩");
    expect(text?.getAttribute("title")).toBe(text?.textContent);
    expect([isDisabled("検討を開始"), isDisabled("詰み探索")]).toEqual([true, true]);
  });
});

test("登録済みの局面なら、課題局面のアイコンを塗りつぶす", () => {
  const fillOf = (name: string) =>
    screen.getByRole("button", { name }).querySelector("svg")?.getAttribute("fill");
  mount();
  expect(fillOf("局面を保存")).toBe("none");
  cleanup();

  bookmarked.value = true;
  mount();
  expect(fillOf("課題局面を編集")).toBe("currentColor");
});
