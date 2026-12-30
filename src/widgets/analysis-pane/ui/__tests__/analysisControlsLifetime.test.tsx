// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";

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

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({ view: { kind: "idle" } })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});
vi.mock("@/entities/mate-search/model/useMateSearch", () => {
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
  return {
    ...mocked,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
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
vi.mock("@/entities/app-config/model/useAppConfig", () => ({
  useAppConfig: () => ({ config: null, setDisplayConfig: vi.fn() }),
}));

const { default: AnalysisControls } = await import("@/widgets/analysis-pane/ui/AnalysisControls");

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
