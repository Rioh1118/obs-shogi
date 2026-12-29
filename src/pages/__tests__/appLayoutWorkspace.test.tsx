// @vitest-environment happy-dom
import type { ComponentType, ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";

const game = { hasKifu: true };
const commands = vi.hoisted(() => ({ analysis: vi.fn(), trial: vi.fn(), endTrial: vi.fn() }));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const view = () => ({ hasKifu: game.hasKifu, currentSfen: "sfen", trial: null });
  const mocked = {
    ...actual,
    useGame: (() => ({
      view: view(),
      state: { selectedPosition: null },
      clearSelection: () => {},
    })) as unknown as typeof actual.useGame,
    useGamePosition: (() => view()) as unknown as typeof actual.useGamePosition,
  };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/widgets/analysis-pane/model/useAnalysisCommands", () => {
  const mocked = { useAnalysisCommands: commands.analysis };
  return mocked satisfies typeof import("@/widgets/analysis-pane/model/useAnalysisCommands");
});
vi.mock("@/features/trial-board", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/trial-board")>();
  const mocked = {
    ...actual,
    useTrialCommands: commands.trial,
    useEndTrialOnGameStart: commands.endTrial,
  };
  return mocked satisfies typeof import("@/features/trial-board");
});

vi.mock(
  "@/pages/AppModalLayer",
  () => ({ default: () => <></> }) satisfies typeof import("@/pages/AppModalLayer"),
);
vi.mock(
  "@/pages/WelcomeScreen",
  () => ({ default: () => <></> }) satisfies typeof import("@/pages/WelcomeScreen"),
);
vi.mock(
  "@/widgets/app-layout-header/ui/AppLayoutHeader",
  () =>
    ({
      default: () => <></>,
    }) satisfies typeof import("@/widgets/app-layout-header/ui/AppLayoutHeader"),
);
vi.mock(
  "@/widgets/game-board/ui/Board",
  () => ({ default: () => <></> }) satisfies typeof import("@/widgets/game-board/ui/Board"),
);
vi.mock(
  "@/widgets/game-board/ui/GameControls",
  () => ({ default: () => <></> }) satisfies typeof import("@/widgets/game-board/ui/GameControls"),
);
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/pages/DockActions",
  () =>
    ({
      default: () => <span>全部のタブの操作</span>,
    }) satisfies typeof import("@/pages/DockActions"),
);
vi.mock(
  "@/widgets/dock/ui/Dock",
  () =>
    ({
      default: ({ actions: Actions }: { actions: ComponentType }) => (
        <section>
          <Actions />
        </section>
      ),
    }) satisfies typeof import("@/widgets/dock/ui/Dock"),
);
vi.mock(
  "@/widgets/kifu-stream/ui/KifuStreamList",
  () =>
    ({
      default: () => {
        throw new Error("一覧の失敗");
      },
    }) satisfies typeof import("@/widgets/kifu-stream/ui/KifuStreamList"),
);
vi.mock(
  "@/widgets/game-board/ui/Hand",
  () =>
    ({
      default: ({ isSente }: { isSente: boolean }) => (
        <div>{isSente ? "先手の駒台" : "後手の駒台"}</div>
      ),
    }) satisfies typeof import("@/widgets/game-board/ui/Hand"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () =>
    ({
      default: ({ side }: { side: string }) => <div>{side}の時計</div>,
    }) satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
);
vi.mock(
  "@/widgets/game-board/ui/GameBoard",
  () =>
    ({
      default: (slots: Record<string, ReactNode>) => (
        <div>
          {Object.entries(slots).map(([name, slot]) => (
            <div key={name} data-testid={name}>
              {slot}
            </div>
          ))}
        </div>
      ),
    }) satisfies typeof import("@/widgets/game-board/ui/GameBoard"),
);

const { default: AppLayout } = await import("@/pages/AppLayout");

function mount() {
  const { container } = render(
    <MemoryRouter initialEntries={["/app"]}>
      <Routes>
        <Route path="/app" element={<AppLayout />} />
      </Routes>
    </MemoryRouter>,
  );
  return container.querySelector<HTMLElement>(".app-layout")!;
}

beforeEach(() => {
  game.hasKifu = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

test("駒台と時計を、後手は盤の左上の側、先手は右下の側に配置する", () => {
  mount();

  expect(screen.getByTestId("topLeft").textContent).toBe("後手の駒台");
  expect(screen.getByTestId("bottomRight").textContent).toBe("先手の駒台");
  expect(screen.getByTestId("goteAside").textContent).toBe("whiteの時計");
  expect(screen.getByTestId("senteAside").textContent).toBe("blackの時計");
});

test("全部のタブで表示する操作を、ドックに渡す", () => {
  const root = mount();

  const dock = root.querySelector<HTMLElement>(".workspace__dock")!;
  expect(within(dock).getByText("全部のタブの操作")).toBeTruthy();
});

test("棋譜の一覧を表示できない場合は、別の棋譜を開く方法を表示する", () => {
  mount();

  expect(screen.getByText("棋譜一覧を表示できませんでした。")).toBeTruthy();
  expect(screen.getByText("別の棋譜を開いてから「再表示」を押してください。")).toBeTruthy();
});

test("棋譜を開いていない間も、検討と検討盤の操作を登録する", () => {
  game.hasKifu = false;
  mount();

  expect(commands.analysis).toHaveBeenCalled();
  expect(commands.trial).toHaveBeenCalled();
  expect(commands.endTrial).toHaveBeenCalled();
});

test("ドックの高さは、境界のダブルクリックで元に戻る", () => {
  const root = mount();
  const edge = screen.getByRole("separator", { name: "ドックの高さ" });
  fireEvent.pointerDown(edge, { button: 0, pointerId: 1, clientY: 500 });
  fireEvent.pointerMove(edge, { pointerId: 1, clientY: 440 });
  expect(root.style.getPropertyValue("--dock-h-set")).toBe("60px");

  fireEvent.doubleClick(edge);
  expect(root.style.getPropertyValue("--dock-h-set")).toBe("");
});
