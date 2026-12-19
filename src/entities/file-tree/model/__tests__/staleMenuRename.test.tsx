// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * 改名の読み直しより前に開いたメニューから「名前を変更」を押すと、右クリックした行が入力欄になる。
 *
 * Rust は木を歩くたびに行の番号を前順で振り直す（`src-tauri/src/workspace/tree.rs` の `next_id`）。
 * メニューは読み直しで閉じないので、番号で行を指すと、読み直した木の別の行が入力欄になる。
 */

const fetchTree = vi.fn();
const renameFile = vi.fn();

vi.mock(
  "@/entities/file-tree/api/service",
  () =>
    ({
      fetchTree: (...a: unknown[]) => fetchTree(...a),
      renameFile: (...a: unknown[]) => renameFile(...a),
      readKifu: vi.fn(),
      moveFile: vi.fn(),
      renameDir: vi.fn(),
      readText: vi.fn(),
      createKifu: vi.fn(),
      createKifuFromJkf: vi.fn(),
      importKifu: vi.fn(),
      createDir: vi.fn(),
      removeFile: vi.fn(),
      removeDir: vi.fn(),
      moveDir: vi.fn(),
      watchStatus: vi.fn().mockResolvedValue("pending"),
    }) satisfies typeof import("@/entities/file-tree/api/service"),
);

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () =>
      ({ setRootDir: () => Promise.resolve({ success: true, data: undefined }) }) as never,
  } satisfies typeof import("@/entities/app-config");
});

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

type Node = {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  kifuInfo?: { format: "kif" };
  children?: Node[];
};

/** Rust と同じく、ルートから前順で "1", "2", … と番号を振った木 */
function walkedTree(names: string[]): Node {
  let id = 0;
  const root: Node = { id: String(++id), name: "ws", path: "/ws", isDirectory: true };
  root.children = [...names].sort().map((name) => ({
    id: String(++id),
    name,
    path: `/ws/${name}`,
    isDirectory: false,
    kifuInfo: { format: "kif" },
  }));
  return root;
}

const ok = <T,>(data: T) => ({ success: true as const, data });

function Probe() {
  const tree = useFileTree();
  const rows = tree.fileTree?.children ?? [];
  const row = (path: string) => rows.find((n) => n.path === path)!;
  return (
    <div>
      <span data-testid="renaming">{tree.renamingPath ?? "-"}</span>
      <button
        data-testid="rename-a"
        onClick={() => void tree.renameNode(row("/ws/a.kif"), "d.kif")}
      />
      <button data-testid="menu-c" onClick={() => tree.openContextMenu(row("/ws/c.kif"), 0, 0)} />
      <button
        data-testid="menu-rename"
        onClick={() => tree.menu && tree.startInlineRename(tree.menu.node)}
      />
    </div>
  );
}

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

it("改名の読み直しの前に開いたメニューから「名前を変更」を押すと、右クリックした行が入力欄になる", async () => {
  fetchTree.mockResolvedValueOnce(ok(walkedTree(["a.kif", "c.kif"])));
  render(
    <FileTreeProvider rootDir="/ws">
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});

  renameFile.mockResolvedValueOnce(ok("/ws/d.kif"));
  let reload: (tree: unknown) => void = () => {};
  fetchTree.mockReturnValueOnce(new Promise((resolve) => (reload = resolve)));
  await act(async () => screen.getByTestId("rename-a").click());
  await act(async () => screen.getByTestId("menu-c").click());
  // 読み直した木では c.kif が "2"、d.kif が "3"。メニューの c.kif は前の木の "3"
  await act(async () => reload(ok(walkedTree(["c.kif", "d.kif"]))));
  await act(async () => screen.getByTestId("menu-rename").click());

  expect(screen.getByTestId("renaming").textContent).toBe("/ws/c.kif");
});
