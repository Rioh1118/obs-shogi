// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

/**
 * ペイン1つの事故で作業画面を丸ごと unmount しない。
 *
 * 上に `RuntimeShell` の境界があるので、ここに境界が無くても白いウィンドウにはならない
 * ——**作業画面がまるごと「作業画面を表示できませんでした。」に置き換わる**だけになる。
 * 見ているものが全部消えるので、何が落ちたのかも分からない。
 *
 * 境界を1枚外しても型でもレンダでも落ちない。受けた境界の名乗りと
 * unmount される範囲の両方をここで固定する。名乗りを見ないと、内側の1枚を外しても
 * 外側が同じ形で受けるので緑のまま通る。
 */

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
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
});

/** どのペインを落とすか。テストごとに1つだけ真にする */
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
// 駒台の脇の時計は対局の進行を読む。中身は `standClock.test.tsx` が見る
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
);
const controls = { default: () => <div data-testid="controls" /> };
// 境界ごとこの層の中に居るので、落ちたときの振る舞いは AppModalLayer.test.tsx が見る
vi.mock("@/pages/AppModalLayer", () => empty);
vi.mock("@/pages/WelcomeScreen", () => empty);
vi.mock("@/widgets/app-layout-header/ui/AppLayoutHeader", () => empty);
vi.mock("@/widgets/game-board/ui/Hand", () => empty);
vi.mock("@/widgets/game-board/ui/GameControls", () => controls);
// **ドックは本物を出す。** 解析の境界はもうページではなくドックの中にあるので、
// 差し替えるとその1枚が検査から消える
vi.mock("@/widgets/analysis-pane/ui/AnalysisControls", () => empty);
vi.mock("@/widgets/analysis-pane/ui/AnalysisStats", () => {
  const mocked = { default: () => <></> };
  return mocked satisfies typeof import("@/widgets/analysis-pane/ui/AnalysisStats");
});
vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: null, setDisplayConfig: vi.fn() }),
}));
vi.mock("@/widgets/kifu-stream/ui/KifuStreamList", () => mockThrowing("kifu", "kifu"));
vi.mock("@/widgets/game-board/ui/Board", () => empty);
vi.mock("@/widgets/game-board/ui/GameBoard", () => mockThrowing("board", "board"));
vi.mock("@/widgets/analysis-pane/ui/AnalysisPane", () => mockThrowing("analysis", "analysis"));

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

beforeEach(() => {
  // 境界が捕まえた例外は `componentDidCatch` と React の両方が出す。出力だけ止める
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
    // **どの境界が受けたかを文言で見る。** 同じ文言だと、盤の境界を外しても
    // 上の境界が同じ画面で受けて退行が見えない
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

  // unmount される範囲がドックの本体で止まること。タブ列まで unmount すると、落ちたビューから
  // 別のビューへ移る（＝`resetKeys` を動かす）唯一の操作が消える
  test("ビューが落ちても、ドックのタブ列は残る", () => {
    throwing.analysis = true;
    const { container } = mount();

    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
  });
});
