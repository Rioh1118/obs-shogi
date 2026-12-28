// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileTreeContextType, FileTreeNode } from "@/entities/file-tree/model/types";

const fetchTree = vi.hoisted(() => vi.fn());
const renameFile = vi.hoisted(() => vi.fn());
const removeFile = vi.hoisted(() => vi.fn());

vi.mock("@/entities/file-tree/api/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree/api/service")>();
  return {
    ...actual,
    fetchTree,
    renameFile,
    removeFile,
    watchStatus: () => Promise.resolve("watching" as const),
  } satisfies typeof import("@/entities/file-tree/api/service");
});

let notifyChange: () => void = () => {};
vi.mock("@/entities/file-tree/api/events", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree/api/events")>();
  return {
    ...actual,
    listenWorkspaceChanges: (onChange: () => void) => {
      notifyChange = onChange;
      return Promise.resolve(() => {});
    },
  } satisfies typeof import("@/entities/file-tree/api/events");
});

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () => ({ setRootDir: vi.fn() }) as never,
  } satisfies typeof import("@/entities/app-config");
});

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

const kifu = (path: string): FileTreeNode => ({
  id: path,
  name: path.split("/").pop() ?? path,
  path,
  isDirectory: false,
  kifuInfo: { format: "kif" },
});

const treeOf = (root: string, ...names: string[]): FileTreeNode => ({
  id: root,
  name: root,
  path: root,
  isDirectory: true,
  children: names.map((name) => kifu(`${root}/${name}`)),
});

const ok = <T,>(data: T) => ({ success: true, data });
const failed = { success: false, error: { code: "permission_denied", message: "x" } };

type Fetch = { root: string; settle: (result: unknown) => Promise<void> };
let fetches: Fetch[];
let tree: FileTreeContextType;

function Probe() {
  tree = useFileTree();
  return null;
}

const view = (rootDir: string | null) => (
  <FileTreeProvider rootDir={rootDir}>
    <Probe />
  </FileTreeProvider>
);

const listed = () => tree.fileTree?.children?.map((node) => node.name);

function fetchAt(index: number): Fetch {
  const found = fetches[index];
  if (!found) throw new Error(`${index + 1}回目の取得が始まっていない（${fetches.length}回）`);
  return found;
}

async function mount() {
  const mounted = render(view("/ws"));
  await act(async () => {});
  return mounted;
}

beforeEach(() => {
  fetches = [];
  fetchTree.mockReset().mockImplementation(
    (root: string) =>
      new Promise((resolve) => {
        fetches.push({ root, settle: (result) => act(async () => resolve(result)) });
      }),
  );
  renameFile.mockReset();
  removeFile.mockReset();
});

afterEach(cleanup);

describe("取得の結果が届く順序", () => {
  it("S1×E5: 読み直しの実行中に名前を変更し、前の取得の結果が後から届いても、新しい結果を保つ", async () => {
    await mount();
    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    act(() => void tree.refreshTree());
    renameFile.mockResolvedValue(ok("/ws/b.kif"));
    await act(async () => void tree.renameNode(kifu("/ws/a.kif"), "b.kif"));

    await fetchAt(2).settle(ok(treeOf("/ws", "b.kif")));
    await fetchAt(1).settle(ok(treeOf("/ws", "a.kif")));

    expect(listed()).toEqual(["b.kif"]);
    expect(tree.isLoading).toBe(false);
  });

  it("後の取得を待っている間は、前の取得の結果を使用しない", async () => {
    await mount();
    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    act(() => void tree.refreshTree());
    renameFile.mockResolvedValue(ok("/ws/b.kif"));
    await act(async () => void tree.renameNode(kifu("/ws/a.kif"), "b.kif"));

    await fetchAt(1).settle(ok(treeOf("/ws", "old.kif")));

    expect(listed()).toEqual(["a.kif"]);
    expect(tree.isLoading).toBe(true);
  });

  it("前の取得の失敗が後から届いても、通知を出さない", async () => {
    await mount();
    act(() => void tree.refreshTree());

    await fetchAt(1).settle(ok(treeOf("/ws", "a.kif")));
    await fetchAt(0).settle(failed);

    expect(tree.error).toBeNull();
    expect(listed()).toEqual(["a.kif"]);
  });

  it("S1×E1: 前のワークスペースの結果を、新しいワークスペースで使用しない", async () => {
    const { rerender } = await mount();
    rerender(view("/other"));
    await act(async () => {});

    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    expect(tree.fileTree).toBeNull();
    expect(tree.isLoading).toBe(true);

    await fetchAt(1).settle(ok(treeOf("/other", "b.kif")));
    expect(tree.fileTree?.path).toBe("/other");
    expect(tree.isLoading).toBe(false);
  });

  it("ワークスペースが変わった後に届いた読み直しの結果は、呼び出し側にも渡さない", async () => {
    const { rerender } = await mount();
    const reloaded = tree.refreshTree();
    rerender(view("/other"));

    await fetchAt(1).settle(ok(treeOf("/ws", "a.kif")));

    expect(await reloaded).toEqual(ok(null));
  });

  it("前のワークスペースで開始した操作が後から完了しても、新しいワークスペースを読み込む", async () => {
    const { rerender } = await mount();
    let finishRemoval: (result: unknown) => void = () => {};
    removeFile.mockReturnValue(new Promise((resolve) => (finishRemoval = resolve)));
    await act(async () => void tree.deleteNode(kifu("/ws/a.kif")));
    rerender(view("/other"));
    await act(async () => {});
    await act(async () => finishRemoval(ok(undefined)));

    for (const fetch of fetches) await fetch.settle(ok(treeOf(fetch.root, "b.kif")));

    expect(tree.fileTree?.path).toBe("/other");
    expect(tree.isLoading).toBe(false);
  });

  it("S1×E14: 外の変更による取得が先に届いたら、最初の読み込みの結果を破棄して、読み込み中を終える", async () => {
    await mount();
    await act(async () => notifyChange());

    await fetchAt(1).settle(ok(treeOf("/ws", "a.kif", "b.kif")));
    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));

    expect(listed()).toEqual(["a.kif", "b.kif"]);
    expect(tree.isLoading).toBe(false);
  });

  it("S1×E14: 最初の読み込みの結果が先に届いたら、外の変更による取得を待たないで使用する", async () => {
    await mount();
    await act(async () => notifyChange());

    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    expect(listed()).toEqual(["a.kif"]);
    expect(tree.isLoading).toBe(false);

    await fetchAt(1).settle(failed);
    expect(listed()).toEqual(["a.kif"]);
  });

  it("前のワークスペースの外の変更による取得の結果を、新しいワークスペースで使用しない", async () => {
    const { rerender } = await mount();
    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    await act(async () => notifyChange());
    rerender(view("/other"));
    await act(async () => {});

    await fetchAt(1).settle(ok(treeOf("/ws", "old.kif")));
    expect(listed()).not.toEqual(["old.kif"]);

    await fetchAt(2).settle(ok(treeOf("/other", "b.kif")));
    expect(tree.fileTree?.path).toBe("/other");
  });

  it("ワークスペースを閉じた後に届いた、外の変更による取得の結果を使用しない", async () => {
    const { rerender } = await mount();
    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    await act(async () => notifyChange());
    rerender(view(null));
    await act(async () => {});
    const closed = tree.fileTree;

    await fetchAt(1).settle(ok(treeOf("/ws", "old.kif")));

    expect(tree.fileTree).toBe(closed);
  });
});

describe("操作の実行中に開始した取得", () => {
  it("別の操作の完了の後の取得が始まったら、先に届いても使用しないで、選択を残す", async () => {
    await mount();
    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif", "c.kif")));
    act(() => tree.selectNode(kifu("/ws/a.kif")));
    let finishRename: (result: unknown) => void = () => {};
    renameFile.mockReturnValue(new Promise((resolve) => (finishRename = resolve)));
    await act(async () => void tree.renameNode(kifu("/ws/a.kif"), "b.kif"));
    removeFile.mockResolvedValue(ok(undefined));
    await act(async () => void tree.deleteNode(kifu("/ws/c.kif")));
    await act(async () => finishRename(ok("/ws/b.kif")));

    await fetchAt(1).settle(ok(treeOf("/ws", "a.kif")));
    await fetchAt(2).settle(ok(treeOf("/ws", "b.kif")));

    expect(listed()).toEqual(["b.kif"]);
    expect(tree.selectedNode?.path).toBe("/ws/b.kif");
  });
});

describe("取得の実行中に失敗した操作", () => {
  it("操作が先に失敗して終わっていれば、取得の結果を使用する", async () => {
    await mount();
    removeFile.mockResolvedValue(failed);
    await act(async () => void tree.deleteNode(kifu("/ws/a.kif")));

    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));

    expect(listed()).toEqual(["a.kif"]);
  });

  it("操作の実行中に届いた結果は使用しないで、操作が失敗した後に取得し直す", async () => {
    await mount();
    let failRemoval: (result: unknown) => void = () => {};
    removeFile.mockReturnValue(new Promise((resolve) => (failRemoval = resolve)));
    await act(async () => void tree.deleteNode(kifu("/ws/a.kif")));

    await fetchAt(0).settle(ok(treeOf("/ws", "a.kif")));
    expect(tree.fileTree).toBeNull();

    await act(async () => failRemoval(failed));
    await fetchAt(1).settle(ok(treeOf("/ws", "a.kif")));

    expect(listed()).toEqual(["a.kif"]);
    expect(tree.isLoading).toBe(false);
  });
});
