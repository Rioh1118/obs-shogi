// @vitest-environment happy-dom
import { createContext, useContext, useState } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree";

/**
 * ツリーの状態が変わっても、描き直す棋譜の行は、自分の行の真偽が変わったものだけ。
 *
 * 行がツリーの Context を丸ごと読むと、メニューを開く・1行を選ぶ・フォルダを開くたびに
 * 見える行の全部が描き直る。`DndContext` に渡す値をツリーの描き直しのたびに作っても、
 * それを読む全行（`useDraggable`）が描き直る。見える行 301 でメニューを開くと
 * 1,938 部品が描き直っていた（診断 2026-12-16 の所見3）。
 *
 * 行は本物を描き、描いた回数は行が呼ぶ `useDraggable` で数える。
 */

const counts = vi.hoisted(() => ({ fileRows: [] as string[] }));

// 描いた棋譜の行のパスを数える。フォルダの行も `useDraggable` を呼ぶので、棋譜だけに絞る
vi.mock("@dnd-kit/core", async () => {
  const actual = await vi.importActual<typeof import("@dnd-kit/core")>("@dnd-kit/core");
  const mocked = {
    ...actual,
    useDraggable: (args: Parameters<typeof actual.useDraggable>[0]) => {
      if (String(args.id).endsWith(".kif")) counts.fileRows.push(String(args.id));
      return actual.useDraggable(args);
    },
  };
  return mocked satisfies typeof import("@dnd-kit/core");
});

function nodeOf(path: string, isDirectory: boolean, children?: FileTreeNode[]): FileTreeNode {
  return { id: `id:${path}`, name: path.split("/").pop() ?? path, path, isDirectory, children };
}

const FILES = Array.from({ length: 5 }, (_, i) => nodeOf(`/ws/a/${i}.kif`, false));
const DIR_A = nodeOf("/ws/a", true, FILES);
const DIR_B = nodeOf("/ws/b", true, [nodeOf("/ws/b/x.kif", false)]);
const ROOT = nodeOf("/ws", true, [DIR_A, DIR_B]);

type FakeTreeState = {
  fileTree: FileTreeNode;
  selectedNode: FileTreeNode | null;
  activeKifuPath: string | null;
  menu: { node: FileTreeNode; x: number; y: number } | null;
  expandedNodes: Set<string>;
  renamingPath: string | null;
  creatingDirParentPath: string | null;
};

const initial: FakeTreeState = {
  fileTree: ROOT,
  selectedNode: null,
  activeKifuPath: null,
  menu: null,
  expandedNodes: new Set(["/ws/a"]),
  renamingPath: null,
  creatingDirParentPath: null,
};

const FakeTreeContext = createContext<FakeTreeState>(initial);

const actions = {
  toggleNode: vi.fn(),
  openKifuNode: vi.fn(),
  selectNode: vi.fn(),
  openContextMenu: vi.fn(),
  closeContextMenu: vi.fn(),
  renameNode: vi.fn(),
  cancelInlineRename: vi.fn(),
  pushError: vi.fn(),
  startInlineRename: vi.fn(),
  deleteNode: vi.fn(),
  moveNode: vi.fn(),
  clearError: vi.fn(),
  refreshTree: vi.fn(),
};

vi.mock("@/entities/file-tree/model/useFileTree", () => {
  const mocked = {
    useFileTree: () =>
      ({
        ...useContext(FakeTreeContext),
        ...actions,
        isLoading: false,
        error: null,
      }) as unknown as ReturnType<
        typeof import("@/entities/file-tree/model/useFileTree").useFileTree
      >,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTree");
});

vi.mock("@/entities/file-tree/model/useFileTreeActions", () => {
  const mocked = {
    useFileTreeActions: () =>
      actions as unknown as ReturnType<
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

vi.mock("@/features/settings/model/useOpenSettings", () => {
  const openSettings = vi.fn();
  const mocked = { useOpenSettings: () => openSettings };
  return mocked satisfies typeof import("@/features/settings/model/useOpenSettings");
});

vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const notifier = { notify: vi.fn(), dismiss: vi.fn() };
  const mocked = {
    ...actual,
    useNotify: (() => notifier) as unknown as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { default: FileTree } = await import("@/widgets/file-tree/ui/FileTree");

let setTree: (update: (prev: FakeTreeState) => FakeTreeState) => void = () => {};

function Harness() {
  const [state, setState] = useState(initial);
  setTree = setState;
  return (
    <FakeTreeContext.Provider value={state}>
      <FileTree />
    </FakeTreeContext.Provider>
  );
}

beforeEach(() => {
  render(<Harness />);
  counts.fileRows.length = 0;
});
afterEach(() => cleanup());

test("メニューを開いても、棋譜の行は描き直さない", () => {
  act(() => setTree((s) => ({ ...s, menu: { node: FILES[0]!, x: 1, y: 2 } })));

  expect(counts.fileRows).toEqual([]);
});

test("1行を選ぶと、描き直す棋譜の行はその行だけ", () => {
  act(() => setTree((s) => ({ ...s, selectedNode: FILES[2]! })));

  expect(counts.fileRows).toEqual(["/ws/a/2.kif"]);
});

test("別のフォルダを開くと、描くのは開いたフォルダの中の行だけ", () => {
  act(() => setTree((s) => ({ ...s, expandedNodes: new Set(["/ws/a", "/ws/b"]) })));

  expect(counts.fileRows).toEqual(["/ws/b/x.kif"]);
});
