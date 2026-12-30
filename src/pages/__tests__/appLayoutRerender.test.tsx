// @vitest-environment happy-dom
import { createContext, useContext, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";

type FakeGame = { hasKifu: boolean; revision: number; inTrial?: boolean };
const FakeGameContext = createContext<FakeGame>({ hasKifu: true, revision: 0 });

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
vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const useFakeGame = () => {
    const game = useContext(FakeGameContext);
    return {
      view: {
        hasKifu: game.hasKifu,
        currentSfen: "sfen",
        revision: game.revision,
        trial: game.inTrial ? { rows: [], selected: 0 } : null,
      },
      state: { selectedPosition: null },
      clearSelection: () => {},
      goToStart: () => {},
      previousMove: () => {},
      nextMove: () => {},
      goToEnd: () => {},
    };
  };
  const mocked = {
    ...actual,
    BoardPreviewScope: ({ children }: { children: ReactNode }) => <>{children}</>,
    useGame: useFakeGame as unknown as typeof actual.useGame,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
  return mocked satisfies typeof import("@/entities/game");
});

vi.mock("@/widgets/analysis-pane/model/useAnalysisCommands", async () => {
  const { useGame } = await import("@/entities/game");
  const mocked = {
    useAnalysisCommands: () => {
      useGame();
    },
  };
  return mocked satisfies typeof import("@/widgets/analysis-pane/model/useAnalysisCommands");
});

const renders = vi.hoisted(() => new Map<string, number>());
function counter(name: string) {
  return {
    default: () => {
      renders.set(name, (renders.get(name) ?? 0) + 1);
      return <></>;
    },
  };
}

vi.mock(
  "@/pages/WorkspacePanels",
  () => ({ WorkspacePanels: () => <></> }) satisfies typeof import("@/pages/WorkspacePanels"),
);
vi.mock(
  "@/pages/AppModalLayer",
  () => counter("modalLayer") satisfies typeof import("@/pages/AppModalLayer"),
);
vi.mock(
  "@/widgets/app-layout-header/ui/AppLayoutHeader",
  () => counter("header") satisfies typeof import("@/widgets/app-layout-header/ui/AppLayoutHeader"),
);
vi.mock(
  "@/widgets/sidebar/ui/Sidebar",
  () => counter("sidebar") satisfies typeof import("@/widgets/sidebar/ui/Sidebar"),
);
vi.mock(
  "@/widgets/game-board/ui/GameBoard",
  () => counter("board") satisfies typeof import("@/widgets/game-board/ui/GameBoard"),
);
vi.mock(
  "@/widgets/game-board/ui/Board",
  () => counter("boardCenter") satisfies typeof import("@/widgets/game-board/ui/Board"),
);
vi.mock(
  "@/widgets/game-board/ui/Hand",
  () => counter("hand") satisfies typeof import("@/widgets/game-board/ui/Hand"),
);
vi.mock(
  "@/widgets/kifu-stream/ui/KifuStreamList",
  () => counter("kifuStream") satisfies typeof import("@/widgets/kifu-stream/ui/KifuStreamList"),
);
vi.mock(
  "@/widgets/trial-list/ui/TrialList",
  () => counter("trialList") satisfies typeof import("@/widgets/trial-list/ui/TrialList"),
);
vi.mock(
  "@/widgets/game-board/ui/GameControls",
  () => counter("controls") satisfies typeof import("@/widgets/game-board/ui/GameControls"),
);
vi.mock(
  "@/widgets/dock/ui/Dock",
  () => counter("dock") satisfies typeof import("@/widgets/dock/ui/Dock"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () => counter("clock") satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
);
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => counter("playNotice") satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/pages/WelcomeScreen",
  () => counter("welcome") satisfies typeof import("@/pages/WelcomeScreen"),
);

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

let setGame: (game: FakeGame) => void = () => {};
function FakeGameProvider({ children }: { children: ReactNode }) {
  const [game, set] = useState<FakeGame>({ hasKifu: true, revision: 0 });
  setGame = set;
  return <FakeGameContext.Provider value={game}>{children}</FakeGameContext.Provider>;
}

let goTo: (url: string) => void = () => {};
function Navigator() {
  const navigate = useNavigate();
  goTo = (url) => void navigate(url);
  return null;
}

function mount() {
  return render(
    <FakeGameProvider>
      <MemoryRouter initialEntries={["/app"]}>
        <Navigator />
        <Routes>
          <Route path="/app" element={<AppLayout />} />
        </Routes>
      </MemoryRouter>
    </FakeGameProvider>,
  );
}

afterEach(() => {
  cleanup();
  renders.clear();
});

const WORKSPACE = ["modalLayer", "header", "sidebar", "board", "kifuStream", "controls", "dock"];

test("棋譜があるまま盤の値が変わっても、作業画面の部品を描き直さない", () => {
  mount();
  for (const name of WORKSPACE) expect(renders.get(name), name).toBe(1);

  for (let revision = 1; revision <= 5; revision += 1) {
    act(() => setGame({ hasKifu: true, revision }));
  }

  for (const name of WORKSPACE) {
    expect(
      renders.get(name),
      `盤の値が変わるたびに ${name} が描き直されている。作業画面のルートが盤の Context を丸ごと読んでいる`,
    ).toBe(1);
  }
});

test("棋譜の有無が変われば、作業画面とようこそ画面を切り替える", () => {
  const { container } = mount();
  expect(container.querySelector(".workspace")).not.toBeNull();

  act(() => setGame({ hasKifu: false, revision: 1 }));
  expect(container.querySelector(".workspace")).toBeNull();
  expect(renders.get("welcome")).toBe(1);

  act(() => setGame({ hasKifu: true, revision: 2 }));
  expect(container.querySelector(".workspace")).not.toBeNull();
});

test("検討盤にいる間は、棋譜の一覧の場所に検討盤の一覧を出す（trial-board.md の AC-T2・AC-T4）", () => {
  mount();
  expect(renders.get("trialList")).toBeUndefined();

  act(() => setGame({ hasKifu: true, revision: 1, inTrial: true }));
  expect(renders.get("trialList")).toBe(1);
  expect(renders.get("kifuStream")).toBe(1);

  act(() => setGame({ hasKifu: true, revision: 2, inTrial: false }));
  expect(renders.get("kifuStream")).toBe(2);
});

test("仕切りを動かしても作業画面の部品を描き直さず、大きさは作業画面のルートの CSS 変数に置く", () => {
  const { container } = mount();
  const root = container.querySelector<HTMLElement>(".app-layout")!;

  const sidebarEdge = screen.getByRole("separator", { name: "サイドバーの幅" });
  fireEvent.pointerDown(sidebarEdge, { button: 0, pointerId: 1, clientX: 100 });
  for (let x = 110; x <= 150; x += 10)
    fireEvent.pointerMove(sidebarEdge, { pointerId: 1, clientX: x });

  const dockEdge = screen.getByRole("separator", { name: "ドックの高さ" });
  fireEvent.pointerDown(dockEdge, { button: 0, pointerId: 2, clientY: 500 });
  for (let y = 490; y >= 440; y -= 10)
    fireEvent.pointerMove(dockEdge, { pointerId: 2, clientY: y });

  expect(root.style.getPropertyValue("--sidebar-w-set")).toBe("50px");
  expect(root.style.getPropertyValue("--dock-h-set")).toBe("60px");
  for (const name of WORKSPACE) {
    expect(renders.get(name), `仕切りを動かすたびに ${name} が描き直されている`).toBe(1);
  }
});

test.each(["study-position-save", "game-start"])(
  "入力するパネル（%s）の間だけ、作業画面とサイドバーを操作できなくする。中は描き直さない",
  (modal) => {
    const { container } = mount();
    const inertClasses = () =>
      [...container.querySelectorAll("[inert]")].map((element) => element.classList[0]);

    act(() => goTo("/app?modal=position-search"));
    expect(inertClasses()).toEqual([]);

    act(() => goTo(`/app?modal=${modal}`));
    expect(inertClasses()).toEqual(["app-layout__sidebar-slot", "workspace"]);

    act(() => goTo("/app"));
    expect(inertClasses()).toEqual([]);
    for (const name of WORKSPACE) expect(renders.get(name), name).toBe(1);
  },
);
