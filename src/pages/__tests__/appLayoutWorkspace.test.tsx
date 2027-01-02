// @vitest-environment happy-dom
import type { ComponentType, ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";

const game = { hasKifu: true };
const config = { current: null as Record<string, unknown> | null };
const commands = vi.hoisted(() => ({ analysis: vi.fn(), trial: vi.fn(), endTrial: vi.fn() }));

vi.mock("@/widgets/play-view/model/useShowResultOnGameOver", () => {
  const mocked = { useShowResultOnGameOver: () => {} };
  return mocked satisfies typeof import("@/widgets/play-view/model/useShowResultOnGameOver");
});
vi.mock("@/entities/app-config/model/useAppConfig", () => {
  const mocked = {
    useAppConfig: (() => ({
      config: config.current,
    })) as unknown as typeof import("@/entities/app-config/model/useAppConfig").useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config/model/useAppConfig");
});
vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const view = () => ({ hasKifu: game.hasKifu, currentSfen: "sfen", trial: null });
  const mocked = {
    ...actual,
    BoardPreviewScope: ({ children }: { children: ReactNode }) => <>{children}</>,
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
  "@/pages/WorkspacePanels",
  () => ({ WorkspacePanels: () => <></> }) satisfies typeof import("@/pages/WorkspacePanels"),
);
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
  () =>
    ({
      default: ({ tools }: { tools?: ReactNode }) => <div data-testid="controls">{tools}</div>,
    }) satisfies typeof import("@/widgets/game-board/ui/GameControls"),
);
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/widgets/analysis-pane/ui/BoardTools",
  () =>
    ({
      BoardTools: () => <span>局面の操作</span>,
    }) satisfies typeof import("@/widgets/analysis-pane/ui/BoardTools"),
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
      default: ({ isSente, form }: { isSente: boolean; form?: "stand" | "strip" }) => (
        <div data-form={form}>{isSente ? "先手の駒台" : "後手の駒台"}</div>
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
  config.current = null;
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

test("標準の配置では、手の移動の操作を棋譜の列に配置する", () => {
  const root = mount();

  const kifuPane = root.querySelector<HTMLElement>(".workspace__kifuPane")!;
  expect(within(kifuPane).getByTestId("controls").textContent).toBe("");
  expect(screen.getByText("先手の駒台").dataset.form).toBe("stand");
});

test("盤を広くする配置では、駒台を1列にして、手の移動と局面の操作を盤の下に配置する", () => {
  config.current = { workspace_layout: "wide-board" };
  const root = mount();

  const boardPane = root.querySelector<HTMLElement>(".workspace__boardPane")!;
  expect(within(boardPane).getByTestId("controls").textContent).toBe("局面の操作");
  expect(screen.getAllByTestId("controls")).toHaveLength(1);
  expect(screen.getByText("先手の駒台").dataset.form).toBe("strip");
});

test("盤を広くする配置では、ドックの下の境界を下へ動かすと高くなり、標準の配置の高さは変わらない", () => {
  config.current = { workspace_layout: "wide-board" };
  const root = mount();

  const edge = screen.getByRole("separator", { name: "ドックの高さ" });
  fireEvent.pointerDown(edge, { button: 0, pointerId: 1, clientY: 300 });
  fireEvent.pointerMove(edge, { pointerId: 1, clientY: 390 });
  expect(root.style.getPropertyValue("--wide-dock-h-set")).toBe("90px");
  expect(root.style.getPropertyValue("--dock-h-set")).toBe("");

  fireEvent.doubleClick(edge);
  expect(root.style.getPropertyValue("--wide-dock-h-set")).toBe("");
});
