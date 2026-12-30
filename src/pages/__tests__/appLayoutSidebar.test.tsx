// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { ReactNode } from "react";

const game = { hasKifu: false };
const clearSelection = vi.fn();

vi.mock("@/widgets/play-view/model/useShowResultOnGameOver", () => {
  const mocked = { useShowResultOnGameOver: () => {} };
  return mocked satisfies typeof import("@/widgets/play-view/model/useShowResultOnGameOver");
});
vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    useGame: (() => ({ view: game })) as unknown as typeof actual.useGame,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/features/clear-board-selection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/clear-board-selection")>();
  const mocked = {
    ...actual,
    useClearBoardSelection: (() =>
      clearSelection) as unknown as typeof actual.useClearBoardSelection,
  };
  return mocked satisfies typeof import("@/features/clear-board-selection");
});

let header: { toggleSidebar: () => void; isSidebarOpen: boolean } | null = null;
vi.mock(
  "@/widgets/app-layout-header/ui/AppLayoutHeader",
  () =>
    ({
      default: (props: { toggleSidebar: () => void; isSidebarOpen: boolean }) => {
        header = props;
        return (
          <button type="button" onPointerDown={(event) => event.stopPropagation()}>
            header
          </button>
        );
      },
    }) satisfies typeof import("@/widgets/app-layout-header/ui/AppLayoutHeader"),
);
let sidebarOpen: boolean | null = null;
vi.mock(
  "@/widgets/sidebar/ui/Sidebar",
  () =>
    ({
      default: ({ isOpen, children }: { isOpen: boolean; children: ReactNode }) => {
        sidebarOpen = isOpen;
        return <div>{children}</div>;
      },
    }) satisfies typeof import("@/widgets/sidebar/ui/Sidebar"),
);

const empty = <></>;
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
vi.mock(
  "@/pages/AppModalLayer",
  () => ({ default: () => empty }) satisfies typeof import("@/pages/AppModalLayer"),
);
vi.mock(
  "@/pages/WelcomeScreen",
  () => ({ default: () => empty }) satisfies typeof import("@/pages/WelcomeScreen"),
);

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
  header = null;
  sidebarOpen = null;
  clearSelection.mockReset();
});
afterEach(cleanup);

describe("サイドバーの開閉", () => {
  test("開いた状態で始まる", () => {
    mount();

    expect(header?.isSidebarOpen).toBe(true);
    expect(sidebarOpen).toBe(true);
  });

  test("ヘッダのボタンで閉じ、もう一度で開く。ヘッダとサイドバーは同じ値を読む", () => {
    const { container } = mount();

    act(() => header!.toggleSidebar());
    expect(header?.isSidebarOpen).toBe(false);
    expect(sidebarOpen).toBe(false);
    expect(container.querySelector(".app-layout--sidebar-closed")).not.toBeNull();

    act(() => header!.toggleSidebar());
    expect(header?.isSidebarOpen).toBe(true);
    expect(sidebarOpen).toBe(true);
    expect(container.querySelector(".app-layout--sidebar-closed")).toBeNull();
  });
});

describe("盤の外を押したときの選択の解除", () => {
  test("画面のどこを押しても、子より先に解除の判定へ渡す", () => {
    mount();

    fireEvent.pointerDown(screen.getByRole("button", { name: "header" }));

    expect(clearSelection).toHaveBeenCalledTimes(1);
  });
});

describe("サイドバーの幅", () => {
  function dragSidebarEdge(dx: number) {
    const edge = screen.getByRole("separator", { name: "サイドバーの幅" });
    fireEvent.pointerDown(edge, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(edge, { pointerId: 1, clientX: 100 + dx });
    return edge;
  }

  test("閉じている間は仕切りを出さず、開き直すと引いた幅が残っている", () => {
    const { container } = mount();
    const root = container.querySelector<HTMLElement>(".app-layout")!;
    dragSidebarEdge(240);

    act(() => header!.toggleSidebar());
    expect(screen.queryByRole("separator", { name: "サイドバーの幅" })).toBeNull();

    act(() => header!.toggleSidebar());
    expect(screen.getByRole("separator", { name: "サイドバーの幅" })).not.toBeNull();
    expect(root.style.getPropertyValue("--sidebar-w-set")).toBe("240px");
  });

  test("仕切りのダブルクリックで、引いた幅を外して既定の式に戻す", () => {
    const { container } = mount();
    const root = container.querySelector<HTMLElement>(".app-layout")!;
    const edge = dragSidebarEdge(240);

    fireEvent.doubleClick(edge);

    expect(root.style.getPropertyValue("--sidebar-w-set")).toBe("");
  });
});
