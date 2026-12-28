// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { FileTreeNode } from "@/entities/file-tree";

const openKifuNode = vi.fn(async () => ({ success: true as const, data: undefined }));
const selectNode = vi.fn();

const tree = {
  activeKifuPath: null as string | null,
  selectedNode: null as FileTreeNode | null,
  renamingPath: null,
  creatingDirParentPath: null,
  expandedNodes: new Set<string>(),
};

const actions = {
  openKifuNode,
  selectNode,
  openContextMenu: vi.fn(),
  renameNode: vi.fn(),
  cancelInlineRename: vi.fn(),
  pushError: vi.fn(),
};

const game = { loadedAbsPath: null as string | null };

vi.mock("@/entities/file-tree", async (actual) => ({
  ...(await actual<typeof import("@/entities/file-tree")>()),
  useFileTreeActions: () => actions,
  commitName: vi.fn(),
}));

const { renderTreeNode } = await import("@/widgets/file-tree/ui/TreeNode");
const { treeRowStateOf } = await import("@/widgets/file-tree/model/treeRowState");

const FileNode = ({ node, level }: { node: FileTreeNode; level: number }) =>
  renderTreeNode(node, level, treeRowStateOf(tree, game.loadedAbsPath));

const nameOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(".node-name")].find((el) => el.textContent === name)!;

const NODE = {
  id: "n1",
  name: "a.kif",
  path: "/ws/a.kif",
  isDirectory: false,
  kifuInfo: { format: "kif" },
} as unknown as FileTreeNode;

const clickNode = () => {
  render(<FileNode node={NODE} level={1} />);
  fireEvent.click(nameOf("a.kif"));
};

beforeEach(() => {
  openKifuNode.mockClear();
  selectNode.mockClear();
  tree.activeKifuPath = null;
  tree.selectedNode = null;
  game.loadedAbsPath = null;
});

afterEach(() => cleanup());

test("棋譜の行は、拡張子を別の箱に出す", () => {
  const { container } = render(<FileNode node={NODE} level={1} />);

  expect(container.querySelector(".node-name__ext")?.textContent).toBe(".kif");
});

describe("棋譜のノードを押したとき", () => {
  test("盤に載っていなければ開きに行く", () => {
    clickNode();

    expect(openKifuNode).toHaveBeenCalledTimes(1);
  });

  test("盤に載っていれば開き直さない", () => {
    game.loadedAbsPath = "/ws/a.kif";
    tree.activeKifuPath = "/ws/a.kif";

    clickNode();

    expect(selectNode).toHaveBeenCalledTimes(1);
    expect(openKifuNode).not.toHaveBeenCalled();
  });

  test("ツリーが開いたと言っていても、盤に載っていなければ開きに行く", () => {
    tree.activeKifuPath = "/ws/a.kif";
    game.loadedAbsPath = "/ws/前の.kif";

    clickNode();

    expect(openKifuNode).toHaveBeenCalledTimes(1);
  });

  test("盤に載っていても、ツリーが別のファイルを掴んでいれば開き直しに行く", () => {
    game.loadedAbsPath = "/ws/a.kif";
    tree.activeKifuPath = "/ws/こわれた.kif";

    clickNode();

    expect(openKifuNode).toHaveBeenCalledTimes(1);
  });
});

describe("読み直した後の選択", () => {
  test("前の走査の節が選ばれていても、同じパスの行を強調する", () => {
    tree.selectedNode = { ...NODE, id: "前の走査" };

    render(<FileNode node={NODE} level={1} />);

    expect(nameOf("a.kif").closest(".node-box")?.className).toContain("node-box__selected");
  });

  test("強調するのは選んだパスの行だけ", () => {
    tree.selectedNode = { ...NODE, id: "前の走査" };
    const other = { ...NODE, id: "n2", name: "b.kif", path: "/ws/b.kif" };

    render(
      <>
        <FileNode node={NODE} level={1} />
        <FileNode node={other} level={1} />
      </>,
    );

    const selected = Array.from(document.querySelectorAll(".node-box__selected"));
    expect(selected).toEqual([nameOf("a.kif").closest(".node-box")]);
  });
});

test("行は自分のパスを目印に持つ。ツリーを開いて行を見える位置へ流すとき、これで行を引く", async () => {
  const { nodePathMarker } = await import("@/entities/file-tree");
  render(<FileNode node={NODE} level={1} />);
  const row = nameOf("a.kif").closest<HTMLElement>(".node-box")!;
  for (const [name, value] of Object.entries(nodePathMarker(NODE.path))) {
    expect(row.getAttribute(name)).toBe(value);
  }
});
