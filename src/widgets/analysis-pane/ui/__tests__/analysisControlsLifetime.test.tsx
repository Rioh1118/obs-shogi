// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";

/**
 * 解析ビューがunmount されても、解析は止まらない。
 *
 * `docs/state-transitions/dock-tabs.md` の不変条件1。ドックがタブのコンテナになったので、
 * このペインはタブを移るだけで unmount される。ここで停止を投げると、
 * **別のタブを覗いた人のエンジンが黙って止まる**——止めた覚えが無いので、
 * 戻ったときに「解析が終わっている」としか見えない。
 *
 * セッションを返すのは `AnalysisProvider`（`RuntimeProviders` 側に居るので、
 * タブを移ってもunmount されない）の仕事。
 */
const analysis = {
  state: {
    isAnalyzing: true,
    starting: false,
    finished: false,
    analyzedSfen: "sfen",
    candidates: [],
  },
  startAnalysis: vi.fn(),
  stopAnalysis: vi.fn(),
};

vi.mock("@/entities/mate-search/model/useMateSearch", () => {
  // 詰み探索をしていない画面。表を持つ間の出し方は `mateSearchPane.test.tsx` が見る
  const mocked = {
    useMateSearch: () => ({
      state: { phase: "closed" as const },
      ownsTable: false,
      availability: "unset" as const,
      toggle: async () => {},
      dismiss: () => {},
    }),
  };
  return mocked satisfies typeof import("@/entities/mate-search/model/useMateSearch");
});
vi.mock("@/entities/analysis", async (actual) => ({
  ...(await actual<typeof import("@/entities/analysis")>()),
  useAnalysis: () => analysis,
  useAnalysisStatus: () => analysis,
}));
vi.mock(
  "@/entities/engine",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/engine")>()),
      useEngine: (() => ({
        state: { phase: "ready" },
        initialize: vi.fn(),
      })) as unknown as typeof import("@/entities/engine").useEngine,
    }) satisfies typeof import("@/entities/engine"),
);
vi.mock("@/entities/game", () => {
  const mocked = { useGame: () => ({ view: { currentSfen: "sfen" } }) };
  return { ...mocked, useGamePosition: () => mocked.useGame().view };
});
vi.mock("@/features/settings/model/useOpenSettings", () => ({
  useOpenSettings: () => vi.fn(),
}));
vi.mock("@/entities/study-positions/model/useStudyPositions", () => ({
  useStudyPositions: () => ({ findBySfen: () => null }),
}));
vi.mock("@/features/board-orientation", () => ({
  useBoardOrientation: () => ({ isGotePov: false, toggle: vi.fn() }),
}));
vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: null, setDisplayConfig: vi.fn() }),
}));

// 検討盤の操作は対局の進行（`useGameSession`）を読む。中身は `features/trial-board` のテストが見る
vi.mock("@/features/trial-board", () => {
  const mocked = {
    PassTurnButton: () => <></>,
    useTrialCommands: () => {},
    useEndTrialOnGameStart: () => {},
  };
  return mocked satisfies typeof import("@/features/trial-board");
});

const { default: AnalysisControls } = await import("../AnalysisControls");

afterEach(() => {
  analysis.stopAnalysis.mockClear();
  cleanup();
});

describe("解析ビューの寿命", () => {
  test("操作列がunmount されても、停止を投げない", () => {
    const { unmount } = render(
      <MemoryRouter>
        <AnalysisControls />
      </MemoryRouter>,
    );

    unmount();

    expect(analysis.stopAnalysis).not.toHaveBeenCalled();
  });
});
