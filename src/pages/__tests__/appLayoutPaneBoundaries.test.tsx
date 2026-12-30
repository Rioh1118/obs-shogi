// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("@/widgets/play-view/model/useShowResultOnGameOver", () => {
  const mocked = { useShowResultOnGameOver: () => {} };
  return mocked satisfies typeof import("@/widgets/play-view/model/useShowResultOnGameOver");
});
vi.mock("@/entities/game", () => {
  const mocked = {
    useGame: () => ({
      view: { hasKifu: true },
      state: { selectedPosition: null },
      clearSelection: vi.fn(),
    }),
  };
  return {
    ...mocked,
    BoardPreviewScope: ({ children }: { children: ReactNode }) => children,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
});

const throwing = { board: false, analysis: false, kifu: false };

function mockThrowing(name: keyof typeof throwing, testId: string) {
  return {
    default: () => {
      if (throwing[name]) throw new Error(`${name} の中で落ちた`);
      return <div data-testid={testId} />;
    },
  };
}

const empty = { default: () => null };
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
);
const controls = { default: () => <div data-testid="controls" /> };
vi.mock(
  "@/pages/WorkspacePanels",
  () => ({ WorkspacePanels: () => <></> }) satisfies typeof import("@/pages/WorkspacePanels"),
);
vi.mock("@/pages/AppModalLayer", () => empty);
vi.mock("@/pages/WelcomeScreen", () => empty);
vi.mock("@/widgets/app-layout-header/ui/AppLayoutHeader", () => empty);
vi.mock("@/widgets/game-board/ui/Hand", () => empty);
vi.mock("@/widgets/game-board/ui/GameControls", () => controls);
vi.mock("@/widgets/analysis-pane/ui/AnalysisControls", () => empty);
vi.mock("@/entities/app-config/model/useAppConfig", () => ({
  useAppConfig: () => ({ config: null, setDisplayConfig: vi.fn() }),
}));
vi.mock("@/widgets/kifu-stream/ui/KifuStreamList", () => mockThrowing("kifu", "kifu"));
vi.mock("@/widgets/game-board/ui/Board", () => empty);
vi.mock("@/widgets/game-board/ui/GameBoard", () => mockThrowing("board", "board"));
vi.mock("@/widgets/analysis-pane/ui/AnalysisPane", () => mockThrowing("analysis", "analysis"));

vi.mock("@/widgets/analysis-pane/model/useAnalysisCommands", () => {
  const mocked = { useAnalysisCommands: () => {} };
  return mocked satisfies typeof import("@/widgets/analysis-pane/model/useAnalysisCommands");
});

vi.mock("@/features/trial-board", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/trial-board")>();
  const mocked = {
    ...actual,
    TrialToggleButton: () => <></>,
    PassTurnButton: () => <></>,
    useTrialCommands: () => {},
    useEndTrialOnGameStart: () => {},
  };
  return mocked satisfies typeof import("@/features/trial-board");
});

const { default: AppLayout } = await import("@/pages/AppLayout");

function mount() {
  return render(
    <MemoryRouter initialEntries={["/app"]}>
      <Routes>
        <Route path="/app" element={<AppLayout />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  throwing.board = false;
  throwing.analysis = false;
  throwing.kifu = false;
  cleanup();
  vi.restoreAllMocks();
});

describe("ペインごとの境界", () => {
  test("盤が落ちても、棋譜一覧と手の移動と解析ペインは残る", () => {
    throwing.board = true;
    const { container } = mount();

    expect(container.querySelector(".workspace"), "作業画面まで unmount している").not.toBeNull();
    expect(screen.getByText("盤を表示できませんでした。")).toBeTruthy();
    expect(container.querySelector('[data-testid="analysis"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="kifu"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="controls"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="board"]')).toBeNull();
  });

  test("解析ペインが落ちても、盤と棋譜一覧は残る", () => {
    throwing.analysis = true;
    const { container } = mount();

    expect(container.querySelector(".workspace"), "作業画面まで unmount している").not.toBeNull();
    expect(screen.getByText("検討を表示できませんでした。")).toBeTruthy();
    expect(container.querySelector('[data-testid="board"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="kifu"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="analysis"]')).toBeNull();
  });

  test("棋譜一覧が落ちても、盤と手の移動と解析ペインは残る", () => {
    throwing.kifu = true;
    const { container } = mount();

    expect(screen.getByText("棋譜一覧を表示できませんでした。")).toBeTruthy();
    expect(container.querySelector('[data-testid="board"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="controls"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="analysis"]')).not.toBeNull();
  });

  test("ビューが落ちても、ドックのタブ列は残る", () => {
    throwing.analysis = true;
    const { container } = mount();

    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
  });
});
