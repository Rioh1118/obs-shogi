// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import type { EngineStatus } from "@/entities/analysis";
import { useKeybindingReceiver } from "@/entities/keybinding";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const analysis = {
  state: { isAnalyzing: false, starting: false, stopping: false },
  startAnalysis: vi.fn(async () => {}),
  stopAnalysis: vi.fn(async () => {}),
};
const engine = { slowStart: false };
const game = {
  view: { hasKifu: true, currentSfen: "P1" as string | null },
  changedInTrial: false,
};
const handlers = vi.hoisted(() => ({ seen: {} as Record<string, { canRun?: () => boolean }> }));
const status = { value: "standing-by" as EngineStatus };
const dock = vi.hoisted(() => ({ lastTab: null as string | null }));
const mate = {
  state: { phase: "closed" as const },
  ownsTable: false,
  availability: "ready" as const,
  toggle: vi.fn(async () => {}),
  dismiss: vi.fn(),
};

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({ view: { kind: "idle" } })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});
vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => ({
      config: { root_dir: null, engine_root: null, dock_last_tab: dock.lastTab },
    })) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});
vi.mock("@/entities/mate-search/model/useMateSearch", () => {
  const mocked = {
    useMateSearch: (() =>
      mate) as unknown as typeof import("@/entities/mate-search/model/useMateSearch").useMateSearch,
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
  const mocked = { ...actual, useEngine: (() => engine) as unknown as typeof actual.useEngine };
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
vi.mock("@/entities/keybinding", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/keybinding")>();
  const useCommandHandlers = (scope: "workspace", given: Record<string, unknown>) => {
    Object.assign(handlers.seen, given);
    (actual.useCommandHandlers as (scope: string, handlers: unknown) => void)(scope, given);
  };
  const mocked = {
    ...actual,
    useCommandHandlers: useCommandHandlers as unknown as typeof actual.useCommandHandlers,
  };
  return mocked satisfies typeof import("@/entities/keybinding");
});
vi.mock("@/widgets/analysis-pane/model/useEngineStatus", () => {
  const mocked = { useEngineStatus: () => status.value };
  return mocked satisfies typeof import("@/widgets/analysis-pane/model/useEngineStatus");
});

const { useAnalysisCommands } = await import("@/widgets/analysis-pane/model/useAnalysisCommands");

const seen = { search: "" };

function Page() {
  useKeybindingReceiver();
  useAnalysisCommands();
  seen.search = useLocation().search;
  return null;
}

function mount() {
  render(
    <MemoryRouter initialEntries={["/app"]}>
      <Page />
    </MemoryRouter>,
  );
}

async function pressCtrl(key: string) {
  let prevented = false;
  await act(async () => {
    prevented = !fireEvent.keyDown(document.body, {
      key,
      code: `Key${key.toUpperCase()}`,
      ctrlKey: true,
    });
  });
  return { prevented };
}

beforeEach(() => {
  analysis.state = { isAnalyzing: false, starting: false, stopping: false };
  engine.slowStart = false;
  game.view = { hasKifu: true, currentSfen: "P1" };
  game.changedInTrial = false;
  status.value = "standing-by";
  mate.ownsTable = false;
  dock.lastTab = null;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("視点を切り替える", () => {
  test("棋譜を開いているとき、先手視点と後手視点を入れ替える", async () => {
    mount();

    await pressCtrl("t");
    expect(new URLSearchParams(seen.search).get("pov")).toBe("gote");
    await pressCtrl("t");
    expect(new URLSearchParams(seen.search).get("pov")).toBeNull();
  });

  test("棋譜が無ければ受けない", async () => {
    game.view = { hasKifu: false, currentSfen: null };
    mount();

    expect(await pressCtrl("t")).toEqual({ prevented: false });
    expect(new URLSearchParams(seen.search).get("pov")).toBeNull();
  });
});

describe("検討を開始・中断する", () => {
  test("止まっていれば始め、検討中なら中断する", async () => {
    mount();
    await pressCtrl("r");
    expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);

    cleanup();
    analysis.state = { isAnalyzing: true, starting: false, stopping: false };
    status.value = "analyzing";
    mount();
    await pressCtrl("r");
    expect(analysis.stopAnalysis).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["エンジンが無い", () => (status.value = "no-engine")],
    ["止めている最中", () => (analysis.state = { ...analysis.state, stopping: true })],
    ["エンジンが落ちて「再起動」が出ている", () => (status.value = "exited")],
    ["局面が無い", () => (game.view = { hasKifu: true, currentSfen: null })],
  ])("%s ときは何も起きない", async (_, arrange) => {
    arrange();
    mount();

    expect(await pressCtrl("r")).toEqual({ prevented: false });
    expect(analysis.startAnalysis).not.toHaveBeenCalled();
    expect(analysis.stopAnalysis).not.toHaveBeenCalled();
  });

  test("前回の設定で「対局」のタブを表示している場合も、「検討」のタブに切り替える", async () => {
    dock.lastTab = "play";
    mount();

    await pressCtrl("r");
    expect(new URLSearchParams(seen.search).get("dock")).toBe("analysis");
  });

  test("ほかのタブを表示している場合は、タブを切り替えない", async () => {
    dock.lastTab = "book";
    mount();

    await pressCtrl("r");
    expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);
    expect(new URLSearchParams(seen.search).get("dock")).toBeNull();
  });

  test("詰み探索が表を持つ間は、操作列の ▶ と同じく表を検討に返して始める", async () => {
    mate.ownsTable = true;
    mount();

    await pressCtrl("r");
    expect(mate.dismiss).toHaveBeenCalledTimes(1);
    expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);
  });
});

describe("詰み探索を開始・中断する", () => {
  test("検討盤で変えた局面が反則なら押せない。ボタンと同じ答え（trial-board.md の AC-T15）", () => {
    mount();
    expect(handlers.seen["mateSearch.toggle"].canRun?.()).toBe(true);
    cleanup();

    game.view = {
      hasKifu: true,
      currentSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/2P6/9/P1PPPPPPP/1B5R1/LNSGKGSNL b - 1",
    };
    game.changedInTrial = true;
    mount();
    expect(handlers.seen["mateSearch.toggle"].canRun?.()).toBe(false);
  });
});
