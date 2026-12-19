// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

/**
 * 棋譜が無ければ `WelcomeScreen`、あれば作業画面。**判断はページが持つ。**
 *
 * 何をもって「ある」とするかは game が `hasKifu` で答える。ページが
 * `view.pieces` や `view.kifu` で問い直すと、同じ問いに2つの答えができる。
 *
 * 狂っても例外は出ない——棋譜があるのに WelcomeScreen が出るか、
 * 棋譜が無いのに空の盤面が出るだけ。ここで切り替えを固定する。
 */

const game = { hasKifu: false };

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
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
});

// 中身はこの検査の対象外。どちらの分岐が選ばれたかだけを見る
const empty = { default: () => null };
// 駒台の脇の時計は対局の進行を読む。中身は `standClock.test.tsx` が見る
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
vi.mock("@/pages/AppModalLayer", () => empty);
vi.mock("@/pages/WelcomeScreen", () => ({ default: () => <div data-testid="welcome" /> }));
vi.mock("@/widgets/dock/ui/Dock", () => empty);
vi.mock("@/widgets/app-layout-header/ui/AppLayoutHeader", () => empty);
vi.mock("@/widgets/kifu-stream/ui/KifuStreamList", () => empty);
vi.mock("@/widgets/game-board/ui/GameBoard", () => empty);
vi.mock("@/widgets/game-board/ui/Board", () => empty);
vi.mock("@/widgets/game-board/ui/Hand", () => empty);
vi.mock("@/widgets/game-board/ui/GameControls", () => empty);

// 検討の操作の手は、検討の provider を読む。手そのものは `useAnalysisCommands.test.tsx` が見る
vi.mock("@/widgets/analysis-pane/model/useAnalysisCommands", () => {
  const mocked = { useAnalysisCommands: () => {} };
  return mocked satisfies typeof import("@/widgets/analysis-pane/model/useAnalysisCommands");
});

// 検討盤の操作は対局の進行（`useGameSession`）を読む。中身は `features/trial-board` のテストが見る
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
    // ドックが無い間、ようこそ画面から始めた対局の姿を出す場所（AC-P14・AC-P18・AC-P19）
    expect(container.querySelector('[data-testid="play-notice"]')).not.toBeNull();
  });

  test("棋譜があれば作業画面", () => {
    game.hasKifu = true;
    const { container } = mount();

    expect(container.querySelector(".workspace")).not.toBeNull();
    expect(container.querySelector('[data-testid="welcome"]')).toBeNull();
  });
});
