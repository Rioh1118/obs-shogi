// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

/**
 * `panel/*` のルートはサイドバーの中に描かれる。
 *
 * ルート表（`AppRouter`）と描画位置（`.sidebar`）の間に `AppLayout` が挟まっていて、
 * **どちらのファイルを読んでも繋がりが見えない。** `Outlet` を消したり別の要素へ
 * 移したりしても、型でもレンダでも落ちない——サイドバーが空になるだけで、
 * 例外もエラー表示も出ない。ここで場所ごと固定する。
 */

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

// 盤・棋譜・解析・モーダルはこの検査の対象外。レイアウトだけ残す
const empty = { default: () => null };
// 駒台の脇の時計は対局の進行を読む。中身は `standClock.test.tsx` が見る
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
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

/** `AppRouter` と同じ入れ子。パネルの中身だけ差し替える */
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
