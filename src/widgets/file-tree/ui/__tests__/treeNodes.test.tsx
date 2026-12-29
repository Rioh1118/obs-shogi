// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import type { ComponentProps, ReactNode } from "react";
import type { FileTreeNode } from "@/entities/file-tree";

const ok = { success: true as const, data: undefined };

const tree = {
  toggleNode: vi.fn(),
  isExpanded: vi.fn((_path: string) => true),
  openContextMenu: vi.fn(),
  creatingDirParentPath: null as string | null,
  cancelCreateDirectory: vi.fn(),
  renamingPath: null as string | null,
  renameNode: vi.fn(async (_node: FileTreeNode, _name: string) => ok),
  cancelInlineRename: vi.fn(),
  pushError: vi.fn(),
  createNewDirectory: vi.fn(async (_parent: string, _name: string) => ok),
  startCreateDirectory: vi.fn(),
  openKifuNode: vi.fn(async () => ok),
  activeKifuPath: null as string | null,
  selectedNode: null as FileTreeNode | null,
  selectNode: vi.fn(),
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

vi.mock("@/entities/file-tree/model/useFileTreeActions", () => {
  const mocked = {
    useFileTreeActions: () =>
      tree as unknown as ReturnType<
        typeof import("@/entities/file-tree/model/useFileTreeActions").useFileTreeActions
      >,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTreeActions");
});

vi.mock("@/entities/game/model/useGame", async () => {
  const actual = await vi.importActual<typeof import("@/entities/game/model/useGame")>(
    "@/entities/game/model/useGame",
  );
  const mocked = { ...actual, useLoadedKifuPath: () => null };
  return mocked satisfies typeof import("@/entities/game/model/useGame");
});

const openModal = vi.fn();
vi.mock("@/shared/lib/router/useURLParams", async () => {
  const actual = await vi.importActual<typeof import("@/shared/lib/router/useURLParams")>(
    "@/shared/lib/router/useURLParams",
  );
  const mocked = {
    ...actual,
    useURLParams: () => ({ openModal }) as unknown as ReturnType<typeof actual.useURLParams>,
  };
  return mocked satisfies typeof import("@/shared/lib/router/useURLParams");
});

const droppables: { id: string; destDir: string }[] = [];
const draggables: { id: string; disabled: boolean }[] = [];
const drag = { overId: null as string | null, draggingId: null as string | null };
vi.mock("@dnd-kit/core", async () => {
  const actual = await vi.importActual<typeof import("@dnd-kit/core")>("@dnd-kit/core");
  const mocked = {
    ...actual,
    useDroppable: (args: Parameters<typeof actual.useDroppable>[0]) => {
      droppables.push({ id: String(args.id), destDir: args.data?.destDir as string });
      return { ...actual.useDroppable(args), isOver: args.id === drag.overId };
    },
    useDraggable: (args: Parameters<typeof actual.useDraggable>[0]) => {
      draggables.push({ id: String(args.id), disabled: !!args.disabled });
      return { ...actual.useDraggable(args), isDragging: args.id === drag.draggingId };
    },
  };
  return mocked satisfies typeof import("@dnd-kit/core");
});

const { default: TreeDirectoryNode } = await import("@/widgets/file-tree/ui/DirectoryNode");
const { default: TreeRootNode } = await import("@/widgets/file-tree/ui/RootNode");
const { renderTreeNode } = await import("@/widgets/file-tree/ui/TreeNode");
const { treeRowStateOf } = await import("@/widgets/file-tree/model/treeRowState");

const rows = () =>
  treeRowStateOf(
    { ...tree, expandedNodes: { has: tree.isExpanded } as unknown as ReadonlySet<string> },
    null,
  );

const DirectoryNode = (props: Omit<ComponentProps<typeof TreeDirectoryNode>, "rows">) => (
  <TreeDirectoryNode {...props} rows={rows()} />
);
const RootNode = ({ node }: { node: FileTreeNode }) => <TreeRootNode node={node} rows={rows()} />;
const FileNode = ({ node, level }: { node: FileTreeNode; level: number }) =>
  renderTreeNode(node, level, rows());

function nodeOf(path: string, isDirectory: boolean, children?: FileTreeNode[]): FileTreeNode {
  const name = path.split("/").pop() ?? path;
  return {
    id: `id:${path}`,
    name,
    path,
    isDirectory,
    children,
  } as FileTreeNode;
}

const KIFU = nodeOf("/ws/研究/a.kif", false);
const DIR = nodeOf("/ws/研究", true, [KIFU]);
const ROOT = nodeOf("/ws", true, [DIR]);

function inDnd(children: ReactNode) {
  return render(<DndContext>{children}</DndContext>);
}

function renderDir(node: FileTreeNode = DIR) {
  return inDnd(
    <DirectoryNode
      node={node}
      level={1}
      renderChild={(child) => <div key={child.path}>{child.name}</div>}
    />,
  );
}

async function typeAndEnter(value: string) {
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value } });
  await act(async () => {
    fireEvent.keyDown(input, { key: "Enter" });
  });
}

const nameOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(".node-name")].find((el) => el.textContent === name)!;

beforeEach(() => {
  vi.clearAllMocks();
  droppables.length = 0;
  draggables.length = 0;
  drag.overId = null;
  drag.draggingId = null;
  tree.isExpanded.mockImplementation(() => true);
  tree.creatingDirParentPath = null;
  tree.renamingPath = null;
  tree.activeKifuPath = null;
  tree.selectedNode = null;
});

afterEach(cleanup);

describe("フォルダの行", () => {
  test("押すとそのフォルダを開閉する", () => {
    renderDir();

    fireEvent.click(screen.getByText("研究"));

    expect(tree.toggleNode).toHaveBeenCalledWith("/ws/研究");
  });

  test("改名の最中は押しても開閉しない", () => {
    tree.renamingPath = DIR.path;
    renderDir();

    fireEvent.click(screen.getByRole("textbox").closest(".node-box") as HTMLElement);

    expect(tree.toggleNode).not.toHaveBeenCalled();
  });

  test("閉じていれば子を描かない", () => {
    tree.isExpanded.mockImplementation(() => false);
    renderDir();

    expect(screen.queryByText("a.kif")).toBeNull();
  });

  test.each([
    [true, "lucide-chevron-down"],
    [false, "lucide-chevron-right"],
  ])("開いているか（%s）を、記号で出す", (isOpen, icon) => {
    tree.isExpanded.mockImplementation(() => isOpen);
    const { container } = renderDir();

    const toggle = container.querySelector(".node-toggle")!;
    expect([...toggle.querySelectorAll("svg")].map((svg) => svg.classList.contains(icon))).toEqual([
      true,
    ]);
  });

  test("右クリックでその行のメニューを開く", () => {
    renderDir();

    fireEvent.contextMenu(screen.getByText("研究"), { clientX: 12, clientY: 34 });

    expect(tree.openContextMenu).toHaveBeenCalledWith(DIR, 12, 34);
  });

  test("改名を確定すると、その行と打った名前で renameNode を呼ぶ", async () => {
    tree.renamingPath = DIR.path;
    renderDir();

    await typeAndEnter("定跡");

    expect(tree.renameNode).toHaveBeenCalledTimes(1);
    expect(tree.renameNode).toHaveBeenCalledWith(DIR, "定跡");
    expect(tree.cancelInlineRename).toHaveBeenCalledTimes(1);
  });

  test("作成の行で確定すると、そのフォルダの中に作る", async () => {
    tree.creatingDirParentPath = DIR.path;
    renderDir();

    await typeAndEnter("新しい");

    expect(tree.createNewDirectory).toHaveBeenCalledWith("/ws/研究", "新しい");
    expect(tree.cancelCreateDirectory).toHaveBeenCalledTimes(1);
    expect(tree.renameNode).not.toHaveBeenCalled();
  });

  test("作成先が別のフォルダなら、作成の行を出さない", () => {
    tree.creatingDirParentPath = "/ws/別";
    renderDir();

    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("閉じているフォルダには作成の行を出さない", () => {
    tree.creatingDirParentPath = DIR.path;
    tree.isExpanded.mockImplementation(() => false);
    renderDir();

    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("改名の最中は作成の行を出さない", () => {
    tree.creatingDirParentPath = DIR.path;
    tree.renamingPath = DIR.path;
    renderDir();

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByRole("textbox")).toHaveProperty("value", "研究");
  });

  test("指を乗せると、そのフォルダを作成先にした操作を出す", () => {
    renderDir();

    fireEvent.mouseEnter(screen.getByText("研究").closest(".node-box") as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "新しいフォルダを作成" }));
    fireEvent.click(screen.getByRole("button", { name: "新しいファイルを作成" }));

    expect(tree.startCreateDirectory).toHaveBeenCalledWith("/ws/研究");
    expect(openModal).toHaveBeenCalledWith("create-file", { dir: "/ws/研究" }, { replace: false });
    expect(tree.toggleNode).not.toHaveBeenCalled();
  });

  test("子は1階層深く描かせる", () => {
    const renderChild = vi.fn((child: FileTreeNode) => <div key={child.path}>{child.name}</div>);
    inDnd(<DirectoryNode node={DIR} level={1} renderChild={renderChild} />);

    expect(renderChild).toHaveBeenCalledWith(KIFU, 2, expect.anything());
  });

  test("落とし先はそのフォルダ自身", () => {
    renderDir();

    expect(droppables).toContainEqual({ id: "drop:dir:/ws/研究", destDir: "/ws/研究" });
  });

  test("改名の最中は掴めない", () => {
    tree.renamingPath = DIR.path;
    renderDir();

    expect(draggables).toContainEqual({ id: "/ws/研究", disabled: true });
  });

  test("作成の行で Escape を押すと作成をやめる", () => {
    tree.creatingDirParentPath = DIR.path;
    renderDir();

    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });

    expect(tree.cancelCreateDirectory).toHaveBeenCalledTimes(1);
    expect(tree.createNewDirectory).not.toHaveBeenCalled();
  });

  test("指を離すと操作を引っ込める", () => {
    renderDir();
    const row = screen.getByText("研究").closest(".node-box") as HTMLElement;

    fireEvent.mouseEnter(row);
    fireEvent.mouseLeave(row);

    expect(screen.queryByRole("button", { name: "新しいフォルダを作成" })).toBeNull();
  });
});

describe("ルートの行", () => {
  const renderRoot = () => inDnd(<RootNode node={ROOT} />);

  test("押すと折りたたみ、もう一度押すと開く", () => {
    renderRoot();

    expect(screen.getByText("研究")).toBeTruthy();
    fireEvent.click(screen.getByText("ws"));
    expect(screen.queryByText("研究")).toBeNull();
    fireEvent.click(screen.getByText("ws"));
    expect(screen.getByText("研究")).toBeTruthy();
  });

  test("改名の最中は押しても折りたたまない", () => {
    tree.renamingPath = ROOT.path;
    renderRoot();

    fireEvent.click(screen.getByDisplayValue("ws").closest(".node-box") as HTMLElement);

    expect(screen.getByText("研究")).toBeTruthy();
  });

  test("右クリックでルートのメニューを開く", () => {
    renderRoot();

    fireEvent.contextMenu(screen.getByText("ws"), { clientX: 1, clientY: 2 });

    expect(tree.openContextMenu).toHaveBeenCalledWith(ROOT, 1, 2);
  });

  test("改名を確定すると、ルートと打った名前で renameNode を呼ぶ", async () => {
    tree.renamingPath = ROOT.path;
    renderRoot();

    await typeAndEnter("ws2");

    expect(tree.renameNode).toHaveBeenCalledWith(ROOT, "ws2");
    expect(tree.cancelInlineRename).toHaveBeenCalledTimes(1);
  });

  test("改名の最中は作成の行を出さない", () => {
    tree.creatingDirParentPath = ROOT.path;
    tree.renamingPath = ROOT.path;
    renderRoot();

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });

  test("走査を打ち切ったなら、子の最後にそう書く", () => {
    inDnd(<RootNode node={{ ...ROOT, truncated: true }} />);

    expect(screen.getByText(/ここから先は読み込めていません/)).toBeTruthy();
  });

  test("作成の行で確定すると、ルートの直下に作る", async () => {
    tree.creatingDirParentPath = ROOT.path;
    renderRoot();

    await typeAndEnter("新しい");

    expect(tree.createNewDirectory).toHaveBeenCalledWith("/ws", "新しい");
  });

  test("折りたたんでいる間は作成の行を出さない", () => {
    tree.creatingDirParentPath = ROOT.path;
    renderRoot();

    fireEvent.click(screen.getByText("ws"));

    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("指を乗せると、ルートを作成先にした操作を出す", () => {
    renderRoot();

    fireEvent.mouseEnter(screen.getByText("ws").closest(".node-box") as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "新しいフォルダを作成" }));

    expect(tree.startCreateDirectory).toHaveBeenCalledWith("/ws");
  });
});

describe("棋譜の行", () => {
  test("改名を確定すると、その行と打った名前で renameNode を呼ぶ", async () => {
    tree.renamingPath = KIFU.path;
    inDnd(<FileNode node={KIFU} level={2} />);

    await typeAndEnter("b.kif");

    expect(tree.renameNode).toHaveBeenCalledWith(KIFU, "b.kif");
    expect(tree.cancelInlineRename).toHaveBeenCalledTimes(1);
  });

  test("落とし先は棋譜の入っているフォルダ", () => {
    inDnd(<FileNode node={KIFU} level={2} />);

    expect(droppables).toContainEqual({ id: "drop:file:/ws/研究/a.kif", destDir: "/ws/研究" });
  });

  test("改名の最中は掴めない", () => {
    tree.renamingPath = KIFU.path;
    inDnd(<FileNode node={KIFU} level={2} />);

    expect(draggables).toContainEqual({ id: "/ws/研究/a.kif", disabled: true });
  });

  test("開かない行には、開閉の記号を出さない", () => {
    const { container } = inDnd(<FileNode node={KIFU} level={2} />);

    expect(container.querySelector(".node-toggle svg")).toBeNull();
  });

  test("改名の最中は押しても開かない", () => {
    tree.renamingPath = KIFU.path;
    inDnd(<FileNode node={KIFU} level={2} />);

    fireEvent.click(screen.getByRole("textbox").closest(".node-box") as HTMLElement);

    expect(tree.selectNode).not.toHaveBeenCalled();
    expect(tree.openKifuNode).not.toHaveBeenCalled();
  });

  test("押すとその行を選んで開く", () => {
    inDnd(<FileNode node={KIFU} level={2} />);

    fireEvent.click(nameOf("a.kif"));

    expect(tree.selectNode).toHaveBeenCalledWith(KIFU);
    expect(tree.openKifuNode).toHaveBeenCalledWith(KIFU);
  });

  test("右クリックでその行のメニューを開く", () => {
    inDnd(<FileNode node={KIFU} level={2} />);

    fireEvent.contextMenu(nameOf("a.kif"), { clientX: 5, clientY: 6 });

    expect(tree.openContextMenu).toHaveBeenCalledWith(KIFU, 5, 6);
  });
});

describe("取り直しを跨いだ行", () => {
  test("入れ子の行で打っている名前が、id の振り直しで消えない", () => {
    const rescanned = (scan: string) => {
      const kifu = { ...nodeOf("/ws/研究/a.kif", false), id: `${scan}:a` };
      const dir = { ...nodeOf("/ws/研究", true, [kifu]), id: `${scan}:dir` };
      return { root: { ...nodeOf("/ws", true, [dir]), id: `${scan}:root` }, kifu };
    };

    const first = rescanned("1");
    tree.renamingPath = first.kifu.path;
    const { rerender } = inDnd(<RootNode node={first.root} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "途中まで" } });

    const second = rescanned("2");
    tree.renamingPath = second.kifu.path;
    rerender(
      <DndContext>
        <RootNode node={second.root} />
      </DndContext>,
    );

    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("途中まで");
  });
});

describe("行のメニュー", () => {
  const rowOf = (name: string) => nameOf(name).closest<HTMLElement>("[data-node-path]")!;
  const kinds = [
    ["棋譜の行", () => inDnd(<FileNode node={KIFU} level={2} />), "a.kif", KIFU],
    ["フォルダの行", () => renderDir(), "研究", DIR],
    ["ルートの行", () => inDnd(<RootNode node={ROOT} />), "ws", ROOT],
  ] as const;

  test.each(kinds)("%s は Tab で止まる", (_, mount, name) => {
    mount();

    expect(rowOf(name).tabIndex).toBe(0);
  });

  test.each(kinds)("%s で Shift+F10 を押すと、その行のメニューを開く", (_, mount, name, node) => {
    mount();

    fireEvent.keyDown(rowOf(name), { key: "F10", shiftKey: true });

    expect(tree.openContextMenu).toHaveBeenCalledWith(node, expect.any(Number), expect.any(Number));
  });

  test.each(kinds)("%s でメニューキーを押すと、その行のメニューを開く", (_, mount, name, node) => {
    mount();

    fireEvent.keyDown(rowOf(name), { key: "ContextMenu" });

    expect(tree.openContextMenu).toHaveBeenCalledWith(node, expect.any(Number), expect.any(Number));
  });

  test.each(kinds)("%s を右クリックすると、開く前に行へフォーカスを置く", (_, mount, name) => {
    mount();
    let focusAtOpen: Element | null = null;
    tree.openContextMenu.mockImplementation(() => void (focusAtOpen = document.activeElement));

    fireEvent.contextMenu(nameOf(name), { clientX: 1, clientY: 2 });

    expect(focusAtOpen).toBe(rowOf(name));
  });

  test("改名の入力欄で押した Shift+F10 では開かない", () => {
    tree.renamingPath = KIFU.path;
    inDnd(<FileNode node={KIFU} level={2} />);

    fireEvent.keyDown(screen.getByRole("textbox"), { key: "F10", shiftKey: true });

    expect(tree.openContextMenu).not.toHaveBeenCalled();
  });
});

describe("ドラッグしている間の行", () => {
  test("ドロップ先のフォルダの行を強調する", () => {
    drag.overId = "drop:dir:/ws/研究";
    renderDir();

    expect(nameOf("研究").closest(".node-box__droppable-over")).not.toBeNull();
  });

  test("動かしている棋譜の行は、離したときのクリックで開かない", () => {
    drag.draggingId = KIFU.path;
    inDnd(<FileNode node={KIFU} level={2} />);

    fireEvent.click(nameOf("a.kif"));

    expect(tree.openKifuNode).not.toHaveBeenCalled();
  });

  test("動かしている行では、省略した名前のツールチップを表示しない", () => {
    const showPopover = vi.fn();
    const tooltip = document.createElement("div");
    Object.assign(tooltip, { id: "filetree-tooltip", showPopover });
    document.body.append(tooltip);
    const show = () => {
      const view = inDnd(<FileNode node={KIFU} level={2} />);
      Object.defineProperty(document.querySelector(".node-name__stem"), "scrollWidth", {
        value: 100,
      });
      fireEvent.pointerEnter(nameOf("a.kif"));
      view.unmount();
    };

    show();
    expect(showPopover).toHaveBeenCalledTimes(1);
    drag.draggingId = KIFU.path;
    show();
    expect(showPopover).toHaveBeenCalledTimes(1);
    tooltip.remove();
  });
});

describe("名前の入力欄と行の種類", () => {
  const nextFrame = () =>
    act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  test.each([
    ["棋譜は、拡張子の手前まで", KIFU, 1],
    ["フォルダは、全部", nodeOf("/ws/v1.0", true), 4],
  ])("%sを選ぶ", async (_, node, end) => {
    tree.renamingPath = node.path;
    inDnd(<>{renderTreeNode(node, 1, rows())}</>);
    await nextFrame();

    expect(screen.getByRole<HTMLInputElement>("textbox").selectionEnd).toBe(end);
  });

  test("フォルダの名前は、`.` の後も同じ色で表示する", () => {
    renderDir(nodeOf("/ws/v1.0", true));

    expect(nameOf("v1.0").querySelector(".node-name__ext")).toBeNull();
  });

  test("入力欄がなくなった後の失敗は、ファイルツリーの失敗として表示する", async () => {
    const error = { code: "invalid_name_reserved", message: "" };
    let refuse = () => {};
    tree.renameNode.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          refuse = () => resolve({ success: false, error } as unknown as typeof ok);
        }),
    );
    tree.renamingPath = KIFU.path;
    const view = inDnd(<FileNode node={KIFU} level={2} />);
    await typeAndEnter("b.kif");
    view.unmount();
    await act(async () => refuse());

    expect(tree.pushError).toHaveBeenCalledWith(error);
  });
});
