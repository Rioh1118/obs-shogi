// @vitest-environment happy-dom
import { createKifuView } from "@/entities/game";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import { parseKifu } from "@/entities/kifu/api/parse";
import { NotificationProvider } from "@/shared/lib/notification/provider";

const jkf = parseKifu(["手合割：平手", "   1 ７六歩(77)", "   2 ３四歩(33)", ""].join("\n"), "kif");

const game = {
  state: {
    jkf,
    cursor: { tesuu: 0, forkPointers: [], tesuuPointer: "0,[]" },
    branchPlan: [],
    loadedAbsPath: "/ws/a.kif" as string | null,
    boardSeq: 1,
    isLoading: false,
  },
  view: { kifu: createKifuView(jkf) as unknown, totalMoves: 2 },
  goToIndex: vi.fn(),
  applyCursor: vi.fn(),
  deleteBranch: vi.fn(),
  swapBranches: vi.fn(),
};

vi.mock("@/entities/game", async (importActual) => ({
  ...(await importActual<typeof import("@/entities/game")>()),
  useGame: () => game,
}));
vi.mock("@/shared/lib/overlayStack", () => ({ useOverlayLayer: () => () => true }));

vi.mock("@/features/kifu-comment-note/ui/KifuCommentNote", () => ({
  default: ({ target }: { target: { boardSeq: number; anchorEl: HTMLElement } | null }) =>
    target && (
      <div
        data-testid="note"
        data-board-seq={String(target.boardSeq)}
        data-anchor-row={String(target.anchorEl.classList.contains("kifu-row"))}
      />
    ),
}));

const { default: KifuStreamList } = await import("@/widgets/kifu-stream/ui/KifuStreamList");

const app = () => <KifuStreamList />;

async function openNote() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(app(), { wrapper: NotificationProvider });
  });

  const buttons = screen.getAllByTitle(/コメントを(開く|追加)/);
  await act(async () => {
    buttons[0].click();
  });
  expect(screen.queryByTestId("note"), "前提: ノートが開いていない").not.toBeNull();
  return view;
}

async function redraw(view: ReturnType<typeof render>) {
  await act(async () => {
    view.rerender(app());
  });
}

beforeEach(() => {
  game.state.loadedAbsPath = "/ws/a.kif";
  game.state.boardSeq = 1;
});

afterEach(() => cleanup());

describe("付箋を置く基準", () => {
  test("押したボタンでなく、下に出るコメントの文を含む行にする", async () => {
    await openNote();
    expect(screen.getByTestId("note").dataset.anchorRow).toBe("true");
  });
});

describe("開いているサーフェスを閉じる合図", () => {
  test("改名・移動では、開いているノートを閉じない", async () => {
    const view = await openNote();

    game.state.loadedAbsPath = "/ws/b.kif";
    await redraw(view);

    expect(screen.queryByTestId("note")).not.toBeNull();
  });

  test("別の棋譜が盤に載ったら、開いているノートを閉じる", async () => {
    const view = await openNote();

    game.state.loadedAbsPath = "/ws/b.kif";
    game.state.boardSeq = 2;
    await redraw(view);

    expect(screen.queryByTestId("note")).toBeNull();
  });

  test("同じ名前で載り直しても、開いているノートを閉じる", async () => {
    const view = await openNote();

    game.state.boardSeq = 2;
    await redraw(view);

    expect(screen.queryByTestId("note")).toBeNull();
  });

  test("ノートへ渡す識別子は、改名で変わらない", async () => {
    const view = await openNote();
    expect(screen.getByTestId("note").getAttribute("data-board-seq")).toBe("1");

    game.state.loadedAbsPath = "/ws/b.kif";
    await redraw(view);

    expect(screen.getByTestId("note").getAttribute("data-board-seq")).toBe("1");
  });
});
