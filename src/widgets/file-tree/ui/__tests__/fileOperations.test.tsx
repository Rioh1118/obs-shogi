// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { memo } from "react";
import type { DndContextProps, DragEndEvent } from "@dnd-kit/core";
import type { FileTreeNode } from "@/entities/file-tree";

const ok = { success: true as const, data: undefined };
type AsyncResultOf<T> = { success: true; data: T } | { success: false; error: string };

function nodeOf(path: string, isDirectory: boolean, children?: FileTreeNode[]): FileTreeNode {
  return {
    id: `id:${path}`,
    name: path.split("/").pop() ?? path,
    path,
    isDirectory,
    children,
  } as FileTreeNode;
}

const KIFU = nodeOf("/ws/研究/a.kif", false);
const SUB = nodeOf("/ws/研究/深い", true, []);
const DIR = nodeOf("/ws/研究", true, [KIFU, SUB]);
const OTHER = nodeOf("/ws/別", true, []);
const ROOT = nodeOf("/ws", true, [DIR, OTHER]);

const tree = {
  fileTree: ROOT as FileTreeNode | null,
  isLoading: false,
  error: null,
  menu: null as { node: FileTreeNode; x: number; y: number } | null,
  deleteNode: vi.fn(async (_node: FileTreeNode) => ok),
  moveNode: vi.fn(async (_node: FileTreeNode, _dest: string) => ok),
  closeContextMenu: vi.fn(),
  startInlineRename: vi.fn(),
  clearError: vi.fn(),
  refreshTree: vi.fn(async () => ok),
};

vi.mock("@/entities/file-tree/model/useFileTree", () => {
  const mocked = {
    useFileTree: () =>
      tree as unknown as ReturnType<
        typeof import("@/entities/file-tree/model/useFileTree").useFileTree
      >,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTree");
});

vi.mock("@/features/settings/model/useOpenSettings", () => {
  const openSettings = vi.fn();
  const mocked = { useOpenSettings: () => openSettings };
  return mocked satisfies typeof import("@/features/settings/model/useOpenSettings");
});

const notify = vi.fn();
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({ notify: notify, dismiss: vi.fn() })) as unknown as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const revealInFileManager = vi.fn(async (_path: string) => ok as AsyncResultOf<void>);
vi.mock("@/shared/api/shell/revealInFileManager", () => {
  const mocked = { revealInFileManager: (path: string) => revealInFileManager(path) };
  return mocked satisfies typeof import("@/shared/api/shell/revealInFileManager");
});

const copyText = vi.fn(async (_text: string) => {});
vi.mock("@/shared/api/clipboard/copyText", () => {
  const mocked = { copyText: (text: string) => copyText(text) };
  return mocked satisfies typeof import("@/shared/api/clipboard/copyText");
});

let dndProps: DndContextProps | null = null;
vi.mock("@dnd-kit/core", async () => {
  const actual = await vi.importActual<typeof import("@dnd-kit/core")>("@dnd-kit/core");
  const mocked = {
    ...actual,
    DndContext: memo(function SpyDndContext(props: DndContextProps) {
      dndProps = props;
      return <actual.DndContext {...props} />;
    }),
  };
  return mocked satisfies typeof import("@dnd-kit/core");
});

vi.mock("@/entities/game/model/useGame", async () => {
  const actual = await vi.importActual<typeof import("@/entities/game/model/useGame")>(
    "@/entities/game/model/useGame",
  );
  const mocked = { ...actual, useLoadedKifuPath: () => null };
  return mocked satisfies typeof import("@/entities/game/model/useGame");
});

vi.mock("@/widgets/file-tree/ui/RootNode", () => {
  const mocked = { default: memo(() => <div>ツリー</div>) };
  return mocked satisfies typeof import("@/widgets/file-tree/ui/RootNode");
});

const { default: FileTree } = await import("@/widgets/file-tree/ui/FileTree");

beforeEach(() => {
  vi.clearAllMocks();
  tree.fileTree = ROOT;
  tree.menu = null;
  dndProps = null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function drop(srcPath: string, destDir: string | undefined) {
  render(<FileTree />);
  const event = {
    active: { id: srcPath },
    over: destDir === undefined ? null : { data: { current: { kind: "drop", destDir } } },
  } as unknown as DragEndEvent;
  await act(async () => {
    await dndProps?.onDragEnd?.(event);
  });
}

describe("ドラッグで移す", () => {
  test("別のフォルダへ落とすと、その節と行き先で moveNode を呼ぶ", async () => {
    await drop(KIFU.path, OTHER.path);

    expect(tree.moveNode).toHaveBeenCalledTimes(1);
    expect(tree.moveNode).toHaveBeenCalledWith(KIFU, "/ws/別");
  });

  test("フォルダを別のフォルダへ移せる", async () => {
    await drop(DIR.path, OTHER.path);

    expect(tree.moveNode).toHaveBeenCalledWith(DIR, "/ws/別");
  });

  test("落とし先が無ければルートへ移す", async () => {
    await drop(KIFU.path, undefined);

    expect(tree.moveNode).toHaveBeenCalledWith(KIFU, "/ws");
  });

  test("今いるフォルダへ落としても移さない", async () => {
    await drop(KIFU.path, DIR.path);

    expect(tree.moveNode).not.toHaveBeenCalled();
  });

  test("フォルダを自分自身へ落としても移さない", async () => {
    await drop(SUB.path, SUB.path);

    expect(tree.moveNode).not.toHaveBeenCalled();
  });

  test("フォルダを自分の中へ落としても移さない", async () => {
    await drop(DIR.path, SUB.path);

    expect(tree.moveNode).not.toHaveBeenCalled();
  });

  test("名前の頭が同じだけの隣のフォルダへは移せる", async () => {
    const sibling = nodeOf("/ws/研究2", true, []);
    tree.fileTree = { ...ROOT, children: [DIR, sibling] } as FileTreeNode;

    await drop(DIR.path, sibling.path);

    expect(tree.moveNode).toHaveBeenCalledWith(DIR, "/ws/研究2");
  });

  test("ツリーに無い節は移さない", async () => {
    await drop("/ws/消えた.kif", OTHER.path);

    expect(tree.moveNode).not.toHaveBeenCalled();
  });

  test("ツリーが無ければ移さない", async () => {
    tree.fileTree = null;

    await drop(KIFU.path, undefined);

    expect(tree.moveNode).not.toHaveBeenCalled();
  });
});

describe("ドロップする場所", () => {
  const collide = (...hits: string[]) => {
    render(<FileTree />);
    const rect = { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 };
    return dndProps!.collisionDetection!({
      active: { id: KIFU.path },
      collisionRect: rect,
      droppableRects: new Map(hits.map((id) => [id, rect])),
      droppableContainers: hits.map((id) => ({ id })),
      pointerCoordinates: { x: 5, y: 5 },
    } as unknown as Parameters<NonNullable<DndContextProps["collisionDetection"]>>[0]).map(
      ({ id }) => id,
    );
  };

  test("行と、一覧の余白が重なる場合は、行を選ぶ", () => {
    expect(collide("drop:blank", "drop:dir:/ws/研究")).toEqual(["drop:dir:/ws/研究"]);
  });

  test("余白だけなら、余白を選ぶ", () => {
    expect(collide("drop:blank")).toEqual(["drop:blank"]);
  });
});

describe("右クリックのメニュー", () => {
  function openMenuOn(node: FileTreeNode) {
    tree.menu = { node, x: 3, y: 4 };
    return render(<FileTree />);
  }

  test("ルートには削除を出さない", () => {
    openMenuOn(ROOT);

    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "名前を変更",
      "場所を開く",
      "パスをコピー",
    ]);
  });

  test("ルート以外には削除を末尾に出す", () => {
    openMenuOn(DIR);

    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "名前を変更",
      "場所を開く",
      "パスをコピー",
      "削除",
    ]);
  });

  test("場所を開くと、その節のパスでファイル管理ソフトを呼ぶ", async () => {
    openMenuOn(KIFU);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "場所を開く" }));
    });

    expect(revealInFileManager).toHaveBeenCalledWith("/ws/研究/a.kif");
    expect(notify).not.toHaveBeenCalled();
    expect(tree.closeContextMenu).toHaveBeenCalled();
  });

  test("場所を開けなければ、そのパスの鍵で知らせる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    revealInFileManager.mockResolvedValueOnce({ success: false, error: "gone" });
    openMenuOn(KIFU);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "場所を開く" }));
    });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      title: "場所を開けませんでした",
      dedupeKey: "reveal:/ws/研究/a.kif",
    });
  });

  test("パスをコピーすると、その節のパスを写す", async () => {
    openMenuOn(DIR);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "パスをコピー" }));
    });

    expect(copyText).toHaveBeenCalledWith("/ws/研究");
    expect(notify).not.toHaveBeenCalled();
  });

  test("パスを写せなければ知らせる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    copyText.mockRejectedValueOnce(new Error("denied"));
    openMenuOn(DIR);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "パスをコピー" }));
    });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ title: "パスをコピーできませんでした" });
  });

  test("改名を押すと、その節の改名を始める", async () => {
    openMenuOn(KIFU);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "名前を変更" }));
    });

    expect(tree.startInlineRename).toHaveBeenCalledWith(KIFU);
    expect(tree.closeContextMenu).toHaveBeenCalled();
  });

  test("削除は確認を挟む。押しただけでは消さない", async () => {
    openMenuOn(KIFU);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    });

    expect(screen.getByText("「a.kif」を削除しますか？")).toBeTruthy();
    expect(tree.deleteNode).not.toHaveBeenCalled();
  });

  test("確認で削除すると、その節で deleteNode を1回呼んで確認を閉じる", async () => {
    openMenuOn(KIFU);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "削除する" }));
    });

    expect(tree.deleteNode).toHaveBeenCalledTimes(1);
    expect(tree.deleteNode).toHaveBeenCalledWith(KIFU);
    expect(screen.queryByText("「a.kif」を削除しますか？")).toBeNull();
  });

  test("確認でキャンセルすると消さない", async () => {
    openMenuOn(KIFU);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    });

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(tree.deleteNode).not.toHaveBeenCalled();
    expect(screen.queryByText("「a.kif」を削除しますか？")).toBeNull();
  });

  describe("削除の実行中に確認を閉じて、もう一度確認を開いた場合", () => {
    async function reopenOn(first: FileTreeNode, second: FileTreeNode) {
      let finish = () => {};
      tree.deleteNode.mockImplementationOnce(
        () => new Promise((resolve) => (finish = () => resolve(ok))),
      );
      const askDelete = () =>
        act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "削除" })));

      const { rerender } = openMenuOn(first);
      await askDelete();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "削除する" })));
      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
      expect(screen.queryByRole("dialog")).toBeNull();

      const askDeleteOf = async (node: FileTreeNode) => {
        tree.menu = { node, x: 10, y: 20 };
        rerender(<FileTree />);
        await askDelete();
      };
      await askDeleteOf(second);
      return { askDeleteOf, finish: () => act(async () => finish()) };
    }

    test.each([
      ["同じ項目", DIR],
      ["その中の項目", KIFU],
    ])("%sなら、もう一度実行できず、削除が終わると閉じる", async (_, second) => {
      const { finish } = await reopenOn(DIR, second);

      expect(screen.getByRole<HTMLButtonElement>("button", { name: "削除中…" }).disabled).toBe(
        true,
      );
      await finish();

      expect(tree.deleteNode).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    test("先の削除が終わった後は、同じ項目の削除をもう一度実行できる", async () => {
      const { finish, askDeleteOf } = await reopenOn(DIR, DIR);
      await finish();

      await askDeleteOf(DIR);

      expect(screen.getByRole<HTMLButtonElement>("button", { name: "削除する" }).disabled).toBe(
        false,
      );
    });

    test("別の項目の削除が先に終わっても、実行中の項目はもう一度実行できない", async () => {
      const { askDeleteOf } = await reopenOn(DIR, OTHER);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "削除する" })));
      expect(tree.deleteNode).toHaveBeenLastCalledWith(OTHER);

      await askDeleteOf(DIR);

      expect(screen.getByRole<HTMLButtonElement>("button", { name: "削除中…" }).disabled).toBe(
        true,
      );
    });

    test("別の項目なら、実行できて、先の削除が終わっても閉じない", async () => {
      const { finish } = await reopenOn(KIFU, DIR);

      expect(screen.getByRole<HTMLButtonElement>("button", { name: "削除する" }).disabled).toBe(
        false,
      );
      await finish();

      expect(screen.getByText("「研究」フォルダを削除しますか？")).toBeTruthy();
      expect(screen.getByRole("button", { name: "削除する" })).toBeTruthy();
    });
  });

  test("フォルダの削除は中身も消えると書く", async () => {
    openMenuOn(DIR);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    });

    expect(screen.getByText("「研究」フォルダを削除しますか？")).toBeTruthy();
    expect(screen.getByText(/フォルダ内のファイルもすべて完全に削除されます/)).toBeTruthy();
  });
});

describe("右クリックのメニューから始めた操作の後のフォーカス", () => {
  function openMenuFromRow(node: FileTreeNode) {
    const row = document.createElement("div");
    row.tabIndex = 0;
    document.body.append(row);
    row.focus();
    tree.menu = { node, x: 3, y: 4 };
    render(<FileTree />);
    return row;
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  test("削除の確認を Escape で閉じると、開いた行へ戻る", async () => {
    const row = openMenuFromRow(KIFU);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    });

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    expect(screen.queryByText("「a.kif」を削除しますか？")).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  test("削除の確認でキャンセルを押すと、開いた行へ戻る", async () => {
    const row = openMenuFromRow(KIFU);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    });

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(document.activeElement).toBe(row);
  });

  test("パスをコピーした後は、開いた行にある", async () => {
    const row = openMenuFromRow(DIR);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "パスをコピー" }));
    });

    expect(document.activeElement).toBe(row);
  });
});
