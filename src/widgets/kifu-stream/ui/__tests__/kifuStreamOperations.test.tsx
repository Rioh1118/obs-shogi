// @vitest-environment happy-dom
import type { ComponentProps } from "react";
import { createKifuView } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { parseKifu } from "@/entities/kifu/api/parse";
import type { DeleteQuery, SwapQuery } from "@/entities/kifu/model/branch";
import type { Notification } from "@/shared/lib/notification/types";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import { NotificationProvider } from "@/shared/lib/notification/provider";

const KIF = [
  "手合割：平手",
  "   1 ７六歩(77)",
  "   2 ３四歩(33)",
  "   3 ２六歩(27)",
  "",
  "変化：2手",
  "   2 ８四歩(83)",
  "",
].join("\n");

const jkf = parseKifu(KIF, "kif");

const NESTED = parseKifu(
  [
    "手合割：平手",
    "   1 ７六歩(77)",
    "   2 ３四歩(33)",
    "   3 ２六歩(27)",
    "",
    "変化：2手",
    "   2 ８四歩(83)",
    "   3 ２六歩(27)",
    "",
    "変化：3手",
    "   3 ６八銀(79)",
    "",
  ].join("\n"),
  "kif",
);

const COMMENTED = parseKifu(
  ["手合割：平手", "   1 ７六歩(77)", "*角道を開ける", "   2 ３四歩(33)", ""].join("\n"),
  "kif",
);

const TWO_LINES = parseKifu(
  [
    "手合割：平手",
    "   1 ７六歩(77)",
    "*角道を開ける",
    "*ここから角換わり",
    "   2 ３四歩(33)",
    "",
  ].join("\n"),
  "kif",
);

const SECOND_MOVE_FORK = [{ te: 2, forkIndex: 0 }];

type Result = { success: true; data: undefined } | { success: false; error: string };

const game = vi.hoisted(() => ({
  state: {
    jkf: null as unknown,
    cursor: { tesuu: 0, forkPointers: [], tesuuPointer: "0,[]" } as {
      tesuu: number;
      forkPointers: unknown[];
      tesuuPointer: string;
    },
    branchPlan: [] as unknown[],
    loadedAbsPath: "/ws/a.kif",
    boardSeq: 1,
    isLoading: false,
  },
  view: { kifu: null as unknown, totalMoves: 3 },
  goToIndex: vi.fn(),
  applyCursor: vi.fn(),
  deleteBranch: vi.fn<(q: DeleteQuery) => Promise<Result>>(),
  swapBranches: vi.fn<(q: SwapQuery) => Promise<Result>>(),
}));

const overlay = vi.hoisted(() => ({ isTop: true }));

const scroll = vi.hoisted(() => ({
  calls: [] as { rowId: string; behavior: ScrollBehavior }[],
  units: [] as (number | undefined)[],
}));

const clock = vi.hoisted(() => ({ now: 10_000 }));

vi.mock("@/widgets/kifu-stream/lib/scrollToRowSafeZone", async (importActual) => {
  const actual =
    await importActual<typeof import("@/widgets/kifu-stream/lib/scrollToRowSafeZone")>();
  const mocked = {
    ...actual,
    scrollToRowSafeZone: (
      _scroller: HTMLElement,
      rowEl: HTMLElement,
      behavior: ScrollBehavior,
      unit?: number,
    ) => {
      scroll.calls.push({ rowId: rowEl.id, behavior });
      scroll.units.push(unit);
    },
  };
  return mocked satisfies typeof import("@/widgets/kifu-stream/lib/scrollToRowSafeZone");
});

vi.mock("@/entities/game", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    useGame: () =>
      ({
        ...game,
        view: { ...game.view, currentTesuu: game.state.cursor.tesuu },
      }) as unknown as ReturnType<typeof actual.useGame>,
  };
  return mocked satisfies typeof import("@/entities/game");
});

vi.mock("@/shared/lib/overlayStack", async (importActual) => {
  const actual = await importActual<typeof import("@/shared/lib/overlayStack")>();
  const mocked = { ...actual, useOverlayLayer: () => () => overlay.isTop };
  return mocked satisfies typeof import("@/shared/lib/overlayStack");
});

vi.mock("@/features/kifu-comment-note/ui/KifuCommentNote", async (importActual) => {
  const actual =
    await importActual<typeof import("@/features/kifu-comment-note/ui/KifuCommentNote")>();
  const mocked = {
    ...actual,
    default: ({ target, onClose }: ComponentProps<typeof actual.default>) => (
      <>
        {target && (
          <div data-testid="note" role="dialog" aria-modal="false" aria-label="付箋">
            <button type="button" onClick={onClose}>
              付箋を閉じる
            </button>
          </div>
        )}
      </>
    ),
  };
  return mocked satisfies typeof import("@/features/kifu-comment-note/ui/KifuCommentNote");
});

const { default: KifuStreamList } = await import("@/widgets/kifu-stream/ui/KifuStreamList");

const ok: Result = { success: true, data: undefined };

const shown: { current: Notification[] } = { current: [] };

function CaptureNotifications() {
  shown.current = useNotifications().notifications;
  return null;
}

const app = () => (
  <>
    <KifuStreamList />
    <CaptureNotifications />
  </>
);

async function mount() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(app(), { wrapper: NotificationProvider });
  });
  return view;
}

function rowOf(te: number): HTMLElement {
  const row = document.getElementById(`kifu-row-${te}`);
  if (!row) throw new Error(`${te}手目の行が無い`);
  return row;
}

async function pressLeft(el: Element) {
  await act(async () => {
    fireEvent.pointerDown(el, { button: 0 });
  });
}

async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el);
  });
}

const list = () => screen.getByRole("grid", { name: "棋譜" });

const rect = (top: number, height: number): DOMRect => ({
  top,
  bottom: top + height,
  left: 0,
  right: 300,
  width: 300,
  height,
  x: 0,
  y: top,
  toJSON: () => ({}),
});

function placeRow(te: number, top: number) {
  vi.spyOn(list(), "getBoundingClientRect").mockReturnValue(rect(0, 400));
  vi.spyOn(rowOf(te), "getBoundingClientRect").mockReturnValue(rect(top, 42));
}

async function openForkMenu(te = 2) {
  await click(within(rowOf(te)).getByTitle("分岐を選択"));
  return screen.getByRole("menu", { name: `${te}手目の分岐` });
}

async function openForkActions(nth: number, te = 2) {
  const menu = await openForkMenu(te);
  await pressLeft(within(menu).getAllByRole("button", { name: "分岐の操作" })[nth]);
  return screen.getByRole("menu", { name: "分岐の操作" });
}

beforeEach(() => {
  overlay.isTop = true;
  scroll.calls = [];
  scroll.units = [];
  clock.now = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => clock.now);
  game.state.cursor = { tesuu: 0, forkPointers: [], tesuuPointer: "0,[]" };
  game.state.branchPlan = [];
  game.state.jkf = jkf;
  game.state.boardSeq = 1;
  game.state.isLoading = false;
  game.view.kifu = createKifuView(jkf);
  game.goToIndex.mockReset();
  game.applyCursor.mockReset();
  game.deleteBranch.mockReset().mockResolvedValue(ok);
  game.swapBranches.mockReset().mockResolvedValue(ok);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function load(kifu: unknown, branchPlan: unknown[] = []) {
  game.state.jkf = kifu;
  game.state.branchPlan = branchPlan;
  game.view.kifu = kifu ? createKifuView(kifu as JKFData) : null;
}

async function redraw(view: ReturnType<typeof render>) {
  await act(async () => {
    view.rerender(app());
  });
}

async function nextFrame() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  });
}

describe("一覧", () => {
  test("手数と総手数を出す", async () => {
    const { container } = await mount();
    expect(container.querySelector(".kifu__status")?.textContent).toBe("開始局面/ 3手");
  });

  test("棋譜が無ければ選ぶよう案内する", async () => {
    game.view.kifu = null;
    await mount();
    expect(screen.getByText("棋譜ファイルを選択してください")).not.toBeNull();
  });

  test("行を押すとその手へ動く", async () => {
    await mount();
    await click(rowOf(3));
    expect(game.goToIndex).toHaveBeenCalledWith(3);
  });

  test("書き込みの最中も、行を押すと局面へ移る", async () => {
    game.state.isLoading = true;
    await mount();
    await click(rowOf(3));
    expect(game.goToIndex).toHaveBeenCalledWith(3);
  });

  test("分岐のバッジは変化のある行にだけ出る", async () => {
    await mount();
    expect(within(rowOf(2)).queryByTitle("分岐を選択")).not.toBeNull();
    expect(within(rowOf(1)).queryByTitle("分岐を選択")).toBeNull();
    expect(within(rowOf(0)).queryByTitle("分岐を選択")).toBeNull();
  });
});

describe("分岐メニュー", () => {
  test("本譜と変化を並べ、選ばれている方に印を付ける", async () => {
    await mount();
    const items = within(await openForkMenu()).getAllByRole("menuitemradio");

    expect(items[0].textContent).toMatch(/^本譜☖３四歩/);
    expect(items[1].textContent).toMatch(/^変化1☖８四歩/);
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  });

  test("変化を選ぶと、その変化へ降りたカーソルを渡して閉じる", async () => {
    await mount();
    const menu = await openForkMenu();

    await pressLeft(within(menu).getAllByRole("menuitemradio")[1]);

    expect(game.applyCursor).toHaveBeenCalledWith({
      tesuu: 2,
      forkPointers: [{ te: 2, forkIndex: 0 }],
    });
    expect(game.goToIndex).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).toBeNull();
  });

  test("選ばれている本譜を押すと、その手へ動くだけ", async () => {
    await mount();
    const menu = await openForkMenu();

    await pressLeft(within(menu).getAllByRole("menuitemradio")[0]);

    expect(game.goToIndex).toHaveBeenCalledWith(2);
    expect(game.applyCursor).not.toHaveBeenCalled();
  });

  test("右ボタンでは選ばない", async () => {
    await mount();
    const menu = await openForkMenu();

    await act(async () => {
      fireEvent.pointerDown(within(menu).getAllByRole("menuitemradio")[1], { button: 2 });
    });

    expect(game.applyCursor).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).not.toBeNull();
  });

  test("Escape で閉じる", async () => {
    await mount();
    await openForkMenu();

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });

    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).toBeNull();
  });

  test("開いたバッジは、開いたメニューを指す", async () => {
    await mount();
    const menu = await openForkMenu();

    const controls = within(rowOf(2)).getByTitle("分岐を選択").getAttribute("aria-controls");

    expect(controls).not.toBeNull();
    expect(document.getElementById(controls ?? "")).toBe(menu);
  });

  test("同じバッジをもう一度押すと閉じる", async () => {
    await mount();
    await openForkMenu();

    await click(within(rowOf(2)).getByTitle("分岐を選択"));

    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).toBeNull();
  });

  test("棋譜が元に戻って、行の分岐がなくなった場合は、閉じる", async () => {
    const view = await mount();
    await openForkMenu();

    load(COMMENTED);
    await redraw(view);

    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("分岐の操作", () => {
  test("先頭の本譜は上へ動かせず、末尾の変化は下へ動かせない", async () => {
    await mount();
    const first = await openForkActions(0);
    expect(within(first).getByRole("menuitem", { name: "上へ" })).toHaveProperty("disabled", true);
    expect(within(first).getByRole("menuitem", { name: "下へ" })).toHaveProperty("disabled", false);

    cleanup();
    await mount();
    const last = await openForkActions(1);
    expect(within(last).getByRole("menuitem", { name: "上へ" })).toHaveProperty("disabled", false);
    expect(within(last).getByRole("menuitem", { name: "下へ" })).toHaveProperty("disabled", true);
  });

  test("変化を上へ動かすと、その変化と1つ上の変化を入れ替える", async () => {
    await mount();
    const actions = await openForkActions(1);

    await click(within(actions).getByRole("menuitem", { name: "上へ" }));

    expect(game.swapBranches).toHaveBeenCalledWith({ te: 2, forkPointers: [], a: 1, b: 0 });
    expect(screen.queryByRole("menu", { name: "分岐の操作" })).toBeNull();
  });

  test("本譜を下へ動かすと、本譜と変化1を入れ替える", async () => {
    await mount();
    const actions = await openForkActions(0);

    await click(within(actions).getByRole("menuitem", { name: "下へ" }));

    expect(game.swapBranches).toHaveBeenCalledWith({ te: 2, forkPointers: [], a: 0, b: 1 });
  });

  test("入れ替えの保存に失敗したら、理由を通知する", async () => {
    game.swapBranches.mockResolvedValue({ success: false, error: "ファイルに書き込めません" });
    await mount();
    const actions = await openForkActions(1);

    await click(within(actions).getByRole("menuitem", { name: "上へ" }));

    expect(shown.current).toEqual([
      expect.objectContaining({
        tier: "danger",
        autoDismiss: false,
        title: "変化の順序を変更できませんでした",
        body: "棋譜は、操作の前の状態に戻りました。（ファイルに書き込めません）",
      }),
    ]);
  });

  test("項目を押し下げた時点では閉じないで、クリックで実行する", async () => {
    await mount();
    const actions = await openForkActions(1);
    const item = within(actions).getByRole("menuitem", { name: "削除" });

    await pressLeft(item);
    expect(item.isConnected).toBe(true);
    await click(item);

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("同じ行の操作をもう一度押すと閉じる", async () => {
    await mount();
    await openForkActions(1);
    const menu = screen.getByRole("menu", { name: "2手目の分岐" });

    await pressLeft(within(menu).getAllByRole("button", { name: "分岐の操作" })[1]);

    expect(screen.queryByRole("menu", { name: "分岐の操作" })).toBeNull();
  });

  test("行の右クリックでも開く", async () => {
    await mount();
    const menu = await openForkMenu();
    const rows = within(menu).getAllByRole("none");

    await act(async () => {
      fireEvent.contextMenu(rows[1]);
    });

    expect(screen.queryByRole("menu", { name: "分岐の操作" })).not.toBeNull();
  });
});

describe("削除の確認", () => {
  test("変化の削除は、確認を挟んでからその変化を消す", async () => {
    await mount();
    const actions = await openForkActions(1);

    await click(within(actions).getByRole("menuitem", { name: "削除" }));

    expect(game.deleteBranch).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "2手目の変化1を削除しますか？" });
    expect(dialog.textContent).toMatch(/８四歩 から先（1手）を削除して/);

    await click(within(dialog).getByRole("button", { name: "削除" }));

    expect(game.deleteBranch).toHaveBeenCalledWith({ te: 2, forkPointers: [], target: 1 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("行の操作の削除は、その手から先の本譜を消す", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });

    const actions = screen.getByRole("menu", { name: "3手目の操作" });
    await click(within(actions).getByRole("menuitem", { name: "削除" }));

    const dialog = screen.getByRole("dialog", { name: "3手目の本譜を削除しますか？" });
    expect(dialog.textContent).toMatch(/２六歩 から先（1手）を削除して/);

    await click(within(dialog).getByRole("button", { name: "削除" }));
    expect(game.deleteBranch).toHaveBeenCalledWith({ te: 3, forkPointers: [], target: 0 });
  });

  test("行の操作のメニューは、右クリックした位置に出し、窓の右下では中に収める", async () => {
    await mount();
    const menuStyle = async (clientX: number, clientY: number) => {
      await act(async () => {
        fireEvent.contextMenu(rowOf(3), { clientX, clientY });
      });
      const { left, top } = screen.getByRole("menu", { name: "3手目の操作" }).style;
      await act(async () => {
        fireEvent.keyDown(document.body, { key: "Escape" });
      });
      return [left, top];
    };

    expect(await menuStyle(210, 120)).toEqual(["210px", "120px"]);
    expect(await menuStyle(window.innerWidth, window.innerHeight)).toEqual([
      `${window.innerWidth - 8}px`,
      `${window.innerHeight - 8}px`,
    ]);
  });

  test("開始局面の行は削除できない", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(0));
    });

    const actions = screen.getByRole("menu", { name: "0手目の操作" });
    expect(within(actions).getByRole("menuitem", { name: "削除" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  test("失敗したら確認を閉じずに理由を出す", async () => {
    game.deleteBranch.mockResolvedValue({ success: false, error: "書き込めません" });
    await mount();
    const actions = await openForkActions(1);
    await click(within(actions).getByRole("menuitem", { name: "削除" }));

    const dialog = screen.getByRole("dialog", { name: "2手目の変化1を削除しますか？" });
    await click(within(dialog).getByRole("button", { name: "削除" }));

    expect(screen.getByRole("alert").textContent).toContain("書き込めません");
    expect(within(dialog).getByRole("button", { name: "削除" })).toHaveProperty("disabled", true);
  });

  test("閉じた後に失敗が返っても、同じ棋譜なら確認を開き直して理由を出す", async () => {
    let settle!: (r: Result) => void;
    game.deleteBranch.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await mount();
    const actions = await openForkActions(1);
    await click(within(actions).getByRole("menuitem", { name: "削除" }));
    await click(screen.getByRole("button", { name: "削除" }));

    await click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await act(async () => settle({ success: false, error: "書き込めません" }));

    expect(screen.getByRole("dialog", { name: "2手目の変化1を削除しますか？" })).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("書き込めません");
  });

  test("閉じた後に棋譜が変わってから失敗が返ったら、確認を開き直さない", async () => {
    let settle!: (r: Result) => void;
    game.deleteBranch.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    const view = await mount();
    const actions = await openForkActions(1);
    await click(within(actions).getByRole("menuitem", { name: "削除" }));
    await click(screen.getByRole("button", { name: "削除" }));
    await click(screen.getByRole("button", { name: "閉じる" }));

    game.state.boardSeq = 2;
    await act(async () => {
      view.rerender(app());
    });
    await act(async () => settle({ success: false, error: "書き込めません" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("書いている間は、その確認だけが「削除中」になる", async () => {
    game.deleteBranch.mockReturnValue(new Promise(() => {}));
    await mount();
    const forkActions = await openForkActions(1);
    await click(within(forkActions).getByRole("menuitem", { name: "削除" }));
    await click(screen.getByRole("button", { name: "削除" }));
    expect(screen.queryByText("削除しています")).not.toBeNull();

    await click(screen.getByRole("button", { name: "閉じる" }));
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    const moveActions = screen.getByRole("menu", { name: "3手目の操作" });
    await click(within(moveActions).getByRole("menuitem", { name: "削除" }));

    const dialog = screen.getByRole("dialog", { name: "3手目の本譜を削除しますか？" });
    expect(within(dialog).queryByText("削除しています")).toBeNull();
  });

  test.each(["キャンセル", "削除"])("「%s」で閉じたら、フォーカスは一覧へ戻る", async (name) => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    const remove = within(screen.getByRole("menu")).getByRole("menuitem", { name: "削除" });
    await act(async () => remove.focus());
    await click(remove);

    await click(screen.getByRole("button", { name }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(list());
  });

  test("棋譜が入れ替わったら確認を閉じる", async () => {
    const view = await mount();
    const actions = await openForkActions(1);
    await click(within(actions).getByRole("menuitem", { name: "削除" }));

    game.state.boardSeq = 2;
    await act(async () => {
      view.rerender(app());
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(game.deleteBranch).not.toHaveBeenCalled();
  });
});

describe("開くサーフェスは1つだけ", () => {
  test("分岐メニューを開くと、行の操作とノートを閉じる", async () => {
    await mount();
    await click(within(rowOf(1)).getByTitle(/コメントを(開く|追加)/));
    expect(screen.queryByTestId("note")).not.toBeNull();

    await openForkMenu();

    expect(screen.queryByTestId("note")).toBeNull();
  });

  test("ノートを開くと、分岐メニューを閉じる", async () => {
    await mount();
    await openForkMenu();

    await click(within(rowOf(1)).getByTitle(/コメントを(開く|追加)/));

    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).toBeNull();
    expect(screen.queryByTestId("note")).not.toBeNull();
  });

  test("行の操作を開くと、分岐メニューとノートを閉じる", async () => {
    await mount();
    await click(within(rowOf(1)).getByTitle(/コメントを(開く|追加)/));

    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });

    expect(screen.queryByTestId("note")).toBeNull();
    expect(screen.queryByRole("menu", { name: "3手目の操作" })).not.toBeNull();
  });

  test("行を押してもノートは閉じない", async () => {
    await mount();
    await click(within(rowOf(1)).getByTitle(/コメントを(開く|追加)/));

    await click(rowOf(3));

    expect(screen.queryByTestId("note")).not.toBeNull();
  });

  describe("ノートを閉じたあとのフォーカス", () => {
    const commentButton = (te: number) => within(rowOf(te)).getByTitle(/コメントを(開く|追加)/);
    const closeNote = () => screen.getByRole("button", { name: "付箋を閉じる" });
    const focus = (el: HTMLElement) => act(async () => el.focus());

    test("いまの手の行で開いたなら、そのボタンへ戻す", async () => {
      await mount();
      await click(commentButton(0));
      await focus(closeNote());

      await click(closeNote());

      expect(document.activeElement).toBe(commentButton(0));
    });

    test("ほかの行で開いたなら、一覧へ戻す", async () => {
      await mount();
      await click(commentButton(1));
      await focus(closeNote());

      await click(closeNote());

      expect(document.activeElement).toBe(list());
    });

    test("どこにも無ければ、開いた側へ戻す", async () => {
      await mount();
      await click(commentButton(1));
      expect(document.activeElement).toBe(document.body);

      await click(closeNote());

      expect(document.activeElement).toBe(list());
    });

    test("モーダルの中にあれば、動かさない", async () => {
      await mount();
      await click(commentButton(1));
      const modal = document.createElement("div");
      modal.innerHTML = '<div role="dialog" aria-modal="true"><button>中</button></div>';
      document.body.append(modal);
      const inside = modal.querySelector("button")!;
      await focus(inside);

      await click(closeNote());

      expect(document.activeElement).toBe(inside);
      modal.remove();
    });

    test("開いたボタンが消えていれば、一覧へ戻す", async () => {
      await mount();
      await click(commentButton(0));
      await focus(closeNote());
      commentButton(0).remove();

      await click(closeNote());

      expect(document.activeElement).toBe(list());
    });

    test("書き込みの最中も、閉じると開いたボタンへ戻す", async () => {
      const view = await mount();
      await click(commentButton(0));
      await focus(closeNote());
      game.state.isLoading = true;
      await redraw(view);

      await click(closeNote());

      expect(document.activeElement).toBe(commentButton(0));
    });

    test("開いた行が一覧の外へ流れていれば、見せる", async () => {
      await mount();
      await click(commentButton(0));
      placeRow(0, 900);
      scroll.calls = [];

      await click(closeNote());

      expect(scroll.calls.map((call) => call.rowId)).toEqual(["kifu-row-0"]);
    });

    test("開いた行が見えていれば、流さない", async () => {
      await mount();
      await click(commentButton(0));
      placeRow(0, 100);
      scroll.calls = [];

      await click(closeNote());

      expect(scroll.calls).toEqual([]);
    });

    test("ほかの部品にあれば、動かさない", async () => {
      await mount();
      await click(commentButton(1));
      await focus(commentButton(0));

      await click(closeNote());

      expect(document.activeElement).toBe(commentButton(0));
    });
  });

  test("ノートのボタンは開いている行でだけ押された形になる", async () => {
    await mount();
    await click(within(rowOf(1)).getByTitle(/コメントを(開く|追加)/));

    expect(
      within(rowOf(1))
        .getByTitle(/コメントを(開く|追加)/)
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(rowOf(2))
        .getByTitle(/コメントを(開く|追加)/)
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });
});

describe("行", () => {
  test.each(["Enter", " "])("行の中のボタンの %s は、行が受けない", async (key) => {
    await mount();

    let untouched = false;
    await act(async () => {
      untouched = fireEvent.keyDown(within(rowOf(2)).getByTitle("分岐を選択"), { key });
    });

    expect(untouched).toBe(true);
    expect(game.goToIndex).not.toHaveBeenCalled();
  });

  test("コメントのある行は、ボタンの題を「開く」、文字を「編集」にする", async () => {
    load(COMMENTED);
    await mount();

    const withComment = within(rowOf(1)).getByTitle("コメントを開く");
    expect(withComment.textContent).toBe("編集");
    expect(withComment.getAttribute("aria-label")).toBe("コメントを開く（1）");
    expect(within(rowOf(2)).queryByTitle("コメントを追加")).not.toBeNull();
  });

  describe("コメントの本文", () => {
    const memo = (te: number) => rowOf(te).querySelector(".kifu-row__memo")?.textContent;
    const firstLine = (te: number) => rowOf(te).querySelector(".kifu-row__firstLine")?.textContent;

    test("いまの手でない行は、1行目だけを出す", async () => {
      load(TWO_LINES);
      await mount();

      expect(firstLine(1)).toBe("角道を開ける");
      expect(memo(1)).toBeUndefined();
    });

    test("いまの手の行は、全部を出す", async () => {
      load(TWO_LINES);
      game.state.cursor = { tesuu: 1, forkPointers: [], tesuuPointer: "1,[]" };
      await mount();

      expect(memo(1)).toBe("角道を開ける\nここから角換わり");
      expect(firstLine(1)).toBeUndefined();
    });

    test("1行目を押しても、その手へ動く", async () => {
      load(TWO_LINES);
      await mount();

      await click(rowOf(1).querySelector(".kifu-row__firstLine")!);

      expect(game.goToIndex).toHaveBeenCalledWith(1);
    });

    test("開いた付箋の付け先のボタンは、いまの手が変わっても作り直さない", async () => {
      load(TWO_LINES);
      game.state.cursor = { tesuu: 1, forkPointers: [], tesuuPointer: "1,[]" };
      const view = await mount();
      const button = within(rowOf(1)).getByTitle("コメントを開く");

      game.state.cursor = { tesuu: 2, forkPointers: [], tesuuPointer: "2,[]" };
      await redraw(view);

      expect(within(rowOf(1)).getByTitle("コメントを開く")).toBe(button);
    });
  });

  describe("選べるほかの手", () => {
    const others = (te: number) => rowOf(te).querySelector(".kifu-row__others")?.textContent;

    test("本譜を降りていれば、変化の手を出す", async () => {
      await mount();

      expect(others(2)).toBe("☖８四歩");
    });

    test("変化を降りていれば、本譜の手を出す", async () => {
      load(NESTED, SECOND_MOVE_FORK);
      await mount();

      expect(others(2)).toBe("☖３四歩");
    });
  });
});

describe("Tab で一覧へ来たとき", () => {
  const tab = (target: Element, key = "Tab") =>
    act(async () => {
      fireEvent.keyUp(target, { key });
    });

  test("いまの手の行が一覧の下へ流れていれば、見せる", async () => {
    await mount();
    placeRow(0, 400);
    scroll.calls = [];

    await tab(list());

    expect(scroll.calls.map((call) => call.rowId)).toEqual(["kifu-row-0"]);
  });

  test("一覧の上へ流れていても、見せる", async () => {
    await mount();
    placeRow(0, -10);
    scroll.calls = [];

    await tab(list());

    expect(scroll.calls.map((call) => call.rowId)).toEqual(["kifu-row-0"]);
  });

  test("見えていれば、流さない", async () => {
    await mount();
    placeRow(0, 358);
    scroll.calls = [];

    await tab(list());

    expect(scroll.calls).toEqual([]);
  });

  test("ほかのキーでは、流さない", async () => {
    await mount();
    placeRow(0, 900);
    scroll.calls = [];

    await tab(list(), "PageDown");

    expect(scroll.calls).toEqual([]);
  });
});

describe("メニューキーと Shift+F10", () => {
  const press = (target: Element, init: KeyboardEventInit) =>
    act(async () => {
      fireEvent.keyDown(target, init);
    });
  const shiftF10 = { key: "F10", shiftKey: true };

  test.each([
    ["Shift+F10", shiftF10],
    ["メニューキー", { key: "ContextMenu" }],
  ])("一覧で %s を押すと、いまの手の行の操作を開く", async (_, init) => {
    game.state.cursor = { tesuu: 3, forkPointers: [], tesuuPointer: "3,[]" };
    await mount();

    await press(list(), init);

    expect(screen.queryByRole("menu", { name: "3手目の操作" })).not.toBeNull();
  });

  test("キーで開いた操作は、いまの手の行の左端と下端に合わせる", async () => {
    game.state.cursor = { tesuu: 3, forkPointers: [], tesuuPointer: "3,[]" };
    await mount();
    vi.spyOn(rowOf(3), "getBoundingClientRect").mockReturnValue(new DOMRect(40, 100, 300, 26));

    await press(list(), shiftF10);

    const { left, top } = screen.getByRole("menu", { name: "3手目の操作" }).style;
    expect([left, top]).toEqual(["40px", "126px"]);
  });

  test("行のボタンで押したキーでは開かない", async () => {
    game.state.cursor = { tesuu: 1, forkPointers: [], tesuuPointer: "1,[]" };
    await mount();

    await press(within(rowOf(1)).getByTitle(/コメントを(開く|追加)/), shiftF10);

    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("書き込みの最中は開かない", async () => {
    game.state.isLoading = true;
    await mount();

    await press(list(), shiftF10);

    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("手の操作のメニューのキー", () => {
  const open = async (te: number) => {
    await act(async () => {
      list().focus();
      fireEvent.contextMenu(rowOf(te));
    });
    return screen.getByRole("menu", { name: `${te}手目の操作` });
  };
  const press = (key: string, init: KeyboardEventInit = {}) =>
    act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
    });

  test("開くと、最初の項目にフォーカスが入る", async () => {
    await mount();

    const menu = await open(3);

    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "削除" }));
  });

  test("押せる項目が無ければ、メニューにフォーカスが入る", async () => {
    await mount();

    const menu = await open(0);

    expect(document.activeElement).toBe(menu);
  });

  test.each(["ArrowDown", "ArrowUp", "Home", "End"])(
    "%s で項目に留まり、既定の動きを止める",
    async (key) => {
      await mount();
      const menu = await open(3);
      const remove = within(menu).getByRole("menuitem", { name: "削除" });

      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      await act(async () => {
        remove.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(remove);
    },
  );

  test("項目を押すと削除の確認が出て、確認を閉じると一覧へ戻る", async () => {
    await mount();
    const menu = await open(3);

    await click(within(menu).getByRole("menuitem", { name: "削除" }));
    expect(screen.queryByRole("menu")).toBeNull();
    await click(screen.getByRole("button", { name: "キャンセル" }));

    expect(document.activeElement).toBe(list());
  });

  test.each([
    ["Tab", "Tab", {}],
    ["Shift+Tab", "Tab", { shiftKey: true }],
    ["Escape", "Escape", {}],
  ])("%s で閉じて、一覧へ戻る", async (_, key, init) => {
    await mount();
    await open(3);

    await press(key, init);

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(list());
  });

  test("Tab は止めない。一覧から次の要素へ進むのはブラウザに任せる", async () => {
    await mount();
    await open(3);

    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    await act(async () => {
      document.activeElement!.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(false);
  });

  test.each(["ctrlKey", "altKey", "metaKey"])("%s を足した Tab では閉じない", async (mod) => {
    await mount();
    await open(3);

    await press("Tab", { [mod]: true });

    expect(screen.queryByRole("menu")).not.toBeNull();
  });
});

describe("行の操作", () => {
  test("同じ行をもう一度右クリックすると閉じる", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    expect(screen.queryByRole("menu", { name: "3手目の操作" })).toBeNull();
  });

  test("行を押すと閉じる", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    await click(rowOf(1));
    expect(screen.queryByRole("menu", { name: "3手目の操作" })).toBeNull();
  });

  test("サーフェスの外を押すと閉じる", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    await act(async () => {
      fireEvent.pointerDown(document.body);
    });
    expect(screen.queryByRole("menu", { name: "3手目の操作" })).toBeNull();
  });

  test("書き込みの最中は右クリックで開かない", async () => {
    game.state.isLoading = true;
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    expect(screen.queryByRole("menu", { name: "3手目の操作" })).toBeNull();
  });

  test("Escape で閉じ、フォーカスを一覧へ返す", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });

    let untouched = true;
    await act(async () => {
      untouched = fireEvent.keyDown(document.body, { key: "Escape" });
    });

    expect(screen.queryByRole("menu", { name: "3手目の操作" })).toBeNull();
    expect(document.activeElement).toBe(list());
    expect(untouched).toBe(false);
  });

  test("一覧を流さずに、フォーカスを返す", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    const focus = vi.spyOn(list(), "focus");

    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  test("Escape でないキーでは閉じない", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });

    let untouched = false;
    await act(async () => {
      untouched = fireEvent.keyDown(document.body, { key: "ArrowDown" });
    });

    expect(screen.queryByRole("menu", { name: "3手目の操作" })).not.toBeNull();
    expect(untouched).toBe(true);
  });

  test("最上位でなければ Escape では閉じない", async () => {
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    overlay.isTop = false;

    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });

    expect(screen.queryByRole("menu", { name: "3手目の操作" })).not.toBeNull();
  });
});

describe("分岐メニューの閉じ方", () => {
  test("開いたバッジの押下からクリックまでで閉じる", async () => {
    await mount();
    await openForkMenu();
    const badge = within(rowOf(2)).getByTitle("分岐を選択");

    await pressLeft(badge);
    await click(badge);

    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).toBeNull();
  });

  test("上に別のサーフェスが重なっている間は Escape を受けない", async () => {
    await mount();
    await openForkMenu();
    overlay.isTop = false;

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });

    expect(screen.queryByRole("menu", { name: "2手目の分岐" })).not.toBeNull();
  });

  test("いまの手の行なら、Escape で閉じたあとバッジへ焦点を戻す", async () => {
    game.state.cursor = { tesuu: 2, forkPointers: [], tesuuPointer: "2,[]" };
    await mount();
    await openForkMenu();

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    await nextFrame();

    expect(document.activeElement).toBe(within(rowOf(2)).getByTitle("分岐を選択"));
  });

  test("書き込みの最中も、Escape で閉じたあとバッジへ焦点を戻す", async () => {
    game.state.cursor = { tesuu: 2, forkPointers: [], tesuuPointer: "2,[]" };
    const view = await mount();
    await openForkMenu();
    game.state.isLoading = true;
    await redraw(view);

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    await nextFrame();

    expect(document.activeElement).toBe(within(rowOf(2)).getByTitle("分岐を選択"));
  });

  test("ほかの行なら、Escape で閉じたあと一覧へ焦点を戻す", async () => {
    await mount();
    await openForkMenu();

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    await nextFrame();

    expect(document.activeElement).toBe(list());
  });

  test("書き込みが始まった後も、変化を選べる", async () => {
    const view = await mount();
    const menu = await openForkMenu();
    game.state.isLoading = true;
    await redraw(view);

    await pressLeft(within(menu).getAllByRole("menuitemradio")[1]);

    expect(game.applyCursor).toHaveBeenCalledWith({
      tesuu: 2,
      forkPointers: [{ te: 2, forkIndex: 0 }],
    });
  });

  test("書き込みが始まった後は、行の右クリックで操作を開かない", async () => {
    const view = await mount();
    const menu = await openForkMenu();
    game.state.isLoading = true;
    await redraw(view);

    await act(async () => {
      fireEvent.contextMenu(within(menu).getAllByRole("none")[1]);
    });

    expect(screen.queryByRole("menu", { name: "分岐の操作" })).toBeNull();
  });

  test("メニューを流すと操作のサーフェスを閉じる", async () => {
    await mount();
    await openForkActions(1);

    await act(async () => {
      fireEvent.scroll(screen.getByRole("menu", { name: "2手目の分岐" }));
    });

    expect(screen.queryByRole("menu", { name: "分岐の操作" })).toBeNull();
  });
});

describe("計画で変化を選んでいるとき", () => {
  test("バッジに選んだ変化の番号を出し、メニューで変化に印を付ける", async () => {
    load(NESTED, SECOND_MOVE_FORK);
    await mount();

    const badge = within(rowOf(2)).getByTitle("分岐を選択");
    expect(badge.querySelector(".kifu-row__count")?.textContent).toBe("1/1");
    const items = within(await openForkMenu()).getAllByRole("menuitemradio");
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  });

  test("ノートは選んだ変化の手で開く", async () => {
    load(NESTED, SECOND_MOVE_FORK);
    await mount();

    await click(within(rowOf(2)).getByTitle(/コメントを(開く|追加)/));

    expect(
      within(rowOf(2))
        .getByTitle(/コメントを(開く|追加)/)
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  test("変化の先の手を入れ替えると、そこまでに選んだ変化を添えて渡す", async () => {
    load(NESTED, SECOND_MOVE_FORK);
    await mount();
    const actions = await openForkActions(1, 3);

    await click(within(actions).getByRole("menuitem", { name: "上へ" }));

    expect(game.swapBranches).toHaveBeenCalledWith({
      te: 3,
      forkPointers: [{ te: 2, forkIndex: 0 }],
      a: 1,
      b: 0,
    });
  });

  test("変化の先の手を消すと、そこまでに選んだ変化を添えて渡す", async () => {
    load(NESTED, SECOND_MOVE_FORK);
    await mount();
    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    await click(
      within(screen.getByRole("menu", { name: "3手目の操作" })).getByRole("menuitem", {
        name: "削除",
      }),
    );
    await click(screen.getByRole("button", { name: "削除" }));

    expect(game.deleteBranch).toHaveBeenCalledWith({
      te: 3,
      forkPointers: [{ te: 2, forkIndex: 0 }],
      target: 0,
    });
  });
});

describe("前の確認の削除が後から返ったとき", () => {
  async function startThenOpenAnother() {
    let settle!: (r: Result) => void;
    game.deleteBranch.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)));
    await mount();
    const actions = await openForkActions(1);
    await click(within(actions).getByRole("menuitem", { name: "削除" }));
    await click(screen.getByRole("button", { name: "削除" }));
    await click(screen.getByRole("button", { name: "閉じる" }));

    await act(async () => {
      fireEvent.contextMenu(rowOf(3));
    });
    const moveActions = screen.getByRole("menu", { name: "3手目の操作" });
    await click(within(moveActions).getByRole("menuitem", { name: "削除" }));
    return settle;
  }

  test("書けても、いま出ている確認は閉じない", async () => {
    const settle = await startThenOpenAnother();

    await act(async () => settle(ok));

    expect(screen.queryByRole("dialog", { name: "3手目の本譜を削除しますか？" })).not.toBeNull();
  });

  test("失敗しても、いま出ている確認を押し退けない", async () => {
    const settle = await startThenOpenAnother();

    await act(async () => settle({ success: false, error: "書き込めません" }));

    expect(screen.queryByRole("dialog", { name: "3手目の本譜を削除しますか？" })).not.toBeNull();
    expect(screen.getByRole("alert").textContent).not.toContain("書き込めません");
  });
});

describe("一覧の位置", () => {
  const moveCursorTo = (tesuu: number) => {
    game.state.cursor = { tesuu, forkPointers: [], tesuuPointer: `${tesuu},[]` };
  };

  test("カーソルが動いたら、その行を見える位置へ流す", async () => {
    const view = await mount();
    clock.now += 1000;
    moveCursorTo(2);
    await redraw(view);

    expect(scroll.calls[scroll.calls.length - 1]).toEqual({
      rowId: "kifu-row-2",
      behavior: "smooth",
    });
  });

  test("続けて動いたら smooth をやめて追従する", async () => {
    const view = await mount();
    clock.now += 50;
    moveCursorTo(2);
    await redraw(view);

    expect(scroll.calls[scroll.calls.length - 1]).toEqual({
      rowId: "kifu-row-2",
      behavior: "auto",
    });
  });

  test.each([
    ["先頭", 0],
    ["途中", 2],
    ["末尾", 3],
  ])("流す先は、コメントで広がった%sの行でなく、1行の高さに揃える", async (_, tesuu) => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("kifu-row--active") ? 78 : 26;
    });
    const view = await mount();
    clock.now += 1000;
    moveCursorTo(tesuu);
    await redraw(view);

    expect(scroll.units[scroll.units.length - 1]).toBe(26);
  });

  test("Escape で閉じたら、分岐の行を見える位置へ戻す", async () => {
    await mount();
    await openForkMenu();
    clock.now += 1000;
    const before = scroll.calls.length;

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    await nextFrame();

    expect(scroll.calls.slice(before)).toEqual([{ rowId: "kifu-row-2", behavior: "smooth" }]);
  });

  test("直前に流していたら、閉じた後の位置合わせは譲る", async () => {
    await mount();
    await openForkMenu();
    clock.now += 50;
    const before = scroll.calls.length;

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    await nextFrame();

    expect(scroll.calls.slice(before)).toEqual([]);
  });
});
