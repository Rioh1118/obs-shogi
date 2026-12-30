// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("@/widgets/play-view/model/useShowResultOnGameOver", () => {
  const mocked = { useShowResultOnGameOver: () => {} };
  return mocked satisfies typeof import("@/widgets/play-view/model/useShowResultOnGameOver");
});
vi.mock("@/entities/game", () => {
  const mocked = {
    useGame: () => ({
      view: { hasKifu: false },
      state: { selectedPosition: null },
      clearSelection: vi.fn(),
    }),
  };
  return {
    ...mocked,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
});

const empty = { default: () => null };
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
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
vi.mock("@/pages/WelcomeScreen", () => empty);
vi.mock("@/widgets/analysis-pane/ui/AnalysisPane", () => empty);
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

function mountPanel() {
  return render(
    <MemoryRouter initialEntries={["/app/panel/filetree"]}>
      <Routes>
        <Route path="/app" element={<AppLayout />}>
          <Route path="panel">
            <Route path="filetree" element={<div data-testid="panel">パネル</div>} />
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe("サイドバーの中身", () => {
  test("panel のルートはサイドバーの中に入る", () => {
    const { container } = mountPanel();

    const panel = container.querySelector('[data-testid="panel"]');
    expect(panel).not.toBeNull();
    expect(panel!.closest(".sidebar")).not.toBeNull();
  });
});
