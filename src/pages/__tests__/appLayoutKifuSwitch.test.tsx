// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";

const game = { hasKifu: false };

vi.mock("@/widgets/play-view/model/useShowResultOnGameOver", () => {
  const mocked = { useShowResultOnGameOver: () => {} };
  return mocked satisfies typeof import("@/widgets/play-view/model/useShowResultOnGameOver");
});
vi.mock("@/entities/app-config/model/useAppConfig", () => {
  const mocked = {
    useAppConfig: (() => ({
      config: null,
    })) as unknown as typeof import("@/entities/app-config/model/useAppConfig").useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config/model/useAppConfig");
});
vi.mock("@/entities/game", () => {
  const mocked = {
    useGame: () => ({
      view: game,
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

const empty = { default: () => null };
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () =>
    ({
      default: () => <div data-testid="play-notice" />,
    }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
);
vi.mock(
  "@/pages/WorkspacePanels",
  () => ({ WorkspacePanels: () => <></> }) satisfies typeof import("@/pages/WorkspacePanels"),
);
vi.mock("@/pages/AppModalLayer", () => empty);
vi.mock("@/pages/WelcomeScreen", () => ({ default: () => <div data-testid="welcome" /> }));
vi.mock("@/widgets/dock/ui/Dock", () => empty);
vi.mock("@/widgets/app-layout-header/ui/AppLayoutHeader", () => empty);
vi.mock("@/widgets/kifu-stream/ui/KifuStreamList", () => empty);
vi.mock("@/widgets/game-board/ui/GameBoard", () => empty);
vi.mock("@/widgets/game-board/ui/Board", () => empty);
vi.mock("@/widgets/game-board/ui/Hand", () => empty);
vi.mock("@/widgets/game-board/ui/GameControls", () => empty);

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

afterEach(() => {
  game.hasKifu = false;
  cleanup();
});

describe("棋譜の有無で画面を切り替える", () => {
  test("棋譜が無ければ WelcomeScreen", () => {
    const { container } = mount();

    expect(container.querySelector('[data-testid="welcome"]')).not.toBeNull();
    expect(container.querySelector(".workspace")).toBeNull();
    expect(container.querySelector('[data-testid="play-notice"]')).not.toBeNull();
  });

  test("棋譜があれば作業画面", () => {
    game.hasKifu = true;
    const { container } = mount();

    expect(container.querySelector(".workspace")).not.toBeNull();
    expect(container.querySelector('[data-testid="welcome"]')).toBeNull();
  });
});
