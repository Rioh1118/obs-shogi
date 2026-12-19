// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { useKeybindingReceiver } from "@/entities/keybinding";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * 作業画面のキーが、ページの置いた操作に繋がっていること。
 *
 * 付け忘れても例外は出ず、押しても何も起きないだけになる。
 * どのキーを受けるかは `features/kifu-navigation-keys` と `entities/keybinding` のテストが見る。
 * キーを受ける `useKeybindingReceiver` は `RuntimeShell` が立てるので、ここでは横に立てる。
 * テストの環境の `userAgent` は Linux と読まれ、`mod` は Ctrl になる
 */

const game = vi.hoisted(() => ({
  view: { hasKifu: true },
  state: { selectedPosition: null },
  clearSelection: vi.fn(),
  goToStart: vi.fn(),
  previousMove: vi.fn(),
  nextMove: vi.fn(),
  goToEnd: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    useGame: (() => game) as unknown as typeof actual.useGame,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
  return mocked satisfies typeof import("@/entities/game");
});

const empty = { default: () => <></> };
// 駒台の脇の時計は対局の進行を読む。中身は `standClock.test.tsx` が見る
vi.mock(
  "@/widgets/play-view/ui/PlayNotice",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/play-view/ui/PlayNotice"),
);
vi.mock(
  "@/widgets/game-clock/ui/StandClock",
  () => ({ default: () => null }) satisfies typeof import("@/widgets/game-clock/ui/StandClock"),
);
vi.mock("@/pages/AppModalLayer", () => empty satisfies typeof import("@/pages/AppModalLayer"));
vi.mock("@/pages/WelcomeScreen", () => empty satisfies typeof import("@/pages/WelcomeScreen"));
vi.mock("@/widgets/dock/ui/Dock", () => empty satisfies typeof import("@/widgets/dock/ui/Dock"));
vi.mock(
  "@/widgets/app-layout-header/ui/AppLayoutHeader",
  () => empty satisfies typeof import("@/widgets/app-layout-header/ui/AppLayoutHeader"),
);
vi.mock(
  "@/widgets/kifu-stream/ui/KifuStreamList",
  () => empty satisfies typeof import("@/widgets/kifu-stream/ui/KifuStreamList"),
);
vi.mock(
  "@/widgets/game-board/ui/GameBoard",
  () => empty satisfies typeof import("@/widgets/game-board/ui/GameBoard"),
);
vi.mock(
  "@/widgets/game-board/ui/GameControls",
  () => empty satisfies typeof import("@/widgets/game-board/ui/GameControls"),
);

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

const seen = { search: "" };

function Receiver() {
  useKeybindingReceiver();
  seen.search = useLocation().search;
  return null;
}

function mount() {
  return render(
    <MemoryRouter initialEntries={["/app"]}>
      <Receiver />
      <Routes>
        <Route path="/app" element={<AppLayout />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("作業画面のキー", () => {
  test.each([
    ["ArrowLeft", "previousMove"],
    ["ArrowRight", "nextMove"],
    ["Home", "goToStart"],
    ["End", "goToEnd"],
  ] as const)("%s は %s", (key, operation) => {
    mount();

    fireEvent.keyDown(document.body, { key });

    expect(game[operation]).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["n", "KeyN", "create-file"],
    ["o", "KeyO", "file-search"],
  ])("Ctrl+%s は %s のモーダルを開く（AC-K13）", (key, code, modal) => {
    mount();

    fireEvent.keyDown(document.body, { key, code, ctrlKey: true });

    const params = new URLSearchParams(seen.search);
    expect(params.get("modal")).toBe(modal);
    // 保存先を渡さない。保存先の既定はツリーのルート（ようこそ画面の「棋譜を作成」と同じ）
    expect(params.get("dir")).toBeNull();
  });

  test("作業画面から外れたら受けない", () => {
    const { unmount } = mount();
    unmount();

    fireEvent.keyDown(document.body, { key: "ArrowRight" });

    expect(game.nextMove).not.toHaveBeenCalled();
  });
});
