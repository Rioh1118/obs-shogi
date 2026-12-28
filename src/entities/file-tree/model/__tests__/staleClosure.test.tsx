// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const removeDir = vi.fn();
const renameDir = vi.fn();
const fetchTree = vi.fn();
const readKifu = vi.fn();
const createKifu = vi.fn();

vi.mock("@/entities/file-tree/api/service", () => ({
  fetchTree: (...a: unknown[]) => fetchTree(...a),
  removeDir: (...a: unknown[]) => removeDir(...a),
  renameDir: (...a: unknown[]) => renameDir(...a),
  readKifu: (...a: unknown[]) => readKifu(...a),
  createKifu: (...a: unknown[]) => createKifu(...a),
  readText: vi.fn(),
  importKifu: vi.fn(),
  createDir: vi.fn(),
  removeFile: vi.fn(),
  renameFile: vi.fn(),
  moveFile: vi.fn(),
  moveDir: vi.fn(),
  watchStatus: vi.fn().mockResolvedValue("pending"),
}));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ setRootDir: vi.fn().mockResolvedValue({ success: true }) }),
}));

vi.mock("@/entities/kifu/api/parse", () => ({
  parseKifuContentToJKF: () => ({ success: true, data: { header: {}, moves: [] } }),
}));

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

const A_DIR = "/ws/A";
const A_KIFU = "/ws/A/a.kif";
const B_KIFU = "/ws/b.kif";
const NEW_KIFU = "/ws/new.kif";

const TREE = {
  id: "root",
  name: "ws",
  path: "/ws",
  isDirectory: true,
  children: [
    {
      id: "a",
      name: "A",
      path: A_DIR,
      isDirectory: true,
      children: [
        {
          id: "a1",
          name: "a.kif",
          path: "/ws/A/a.kif",
          isDirectory: false,
          kifuInfo: { format: "kif" as const },
        },
      ],
    },
    {
      id: "b",
      name: "b.kif",
      path: B_KIFU,
      isDirectory: false,
      kifuInfo: { format: "kif" as const },
    },
  ],
};

function findNode(path: string) {
  const walk = (n: typeof TREE): typeof TREE | undefined => {
    if (n.path === path) return n;
    for (const c of n.children ?? []) {
      const hit = walk(c as typeof TREE);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(TREE)!;
}

function Probe() {
  const { activeKifuPath, deleteNode, openKifuNode } = useFileTree();
  return (
    <div>
      <span data-testid="active">{activeKifuPath ?? "-"}</span>
      <button data-testid="delete-a" onClick={() => void deleteNode(findNode(A_DIR) as never)}>
        delete
      </button>
      <button data-testid="open-a" onClick={() => void openKifuNode(findNode(A_KIFU) as never)}>
        open a
      </button>
      <button data-testid="open-b" onClick={() => void openKifuNode(findNode(B_KIFU) as never)}>
        open b
      </button>
    </div>
  );
}

function CreateThenSelect({ onResult }: { onResult: (found: boolean) => void }) {
  const { createNewFile, selectNodeByAbsPath } = useFileTree();
  return (
    <button
      data-testid="create-then-select"
      onClick={() => {
        void (async () => {
          const created = await createNewFile("/ws", {
            fileName: "new.kif",
            format: "kif",
          } as never);
          if (!created.success) return;
          onResult(selectNodeByAbsPath(created.data, { forceReopen: true }));
        })();
      }}
    >
      create
    </button>
  );
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  fetchTree.mockResolvedValue({ success: true, data: TREE });
  readKifu.mockResolvedValue({ success: true, data: "" });
});

describe("IPC を跨いだあとの読み出し", () => {
  it("削除の途中で開いた棋譜を、削除の完了で閉じない", async () => {
    let finishDelete: () => void = () => {};
    removeDir.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishDelete = () => resolve({ success: true, data: undefined });
        }),
    );

    render(
      <FileTreeProvider rootDir="/ws">
        <Probe />
      </FileTreeProvider>,
    );
    await act(async () => {});

    await act(async () => {
      screen.getByTestId("open-a").click();
    });
    expect(screen.getByTestId("active").textContent).toBe(A_KIFU);

    await act(async () => {
      screen.getByTestId("delete-a").click();
    });

    await act(async () => {
      screen.getByTestId("open-b").click();
    });
    expect(screen.getByTestId("active").textContent).toBe(B_KIFU);

    await act(async () => {
      finishDelete();
      await Promise.resolve();
    });

    expect(screen.getByTestId("active").textContent).toBe(B_KIFU);
  });

  it("作った棋譜を、作る前に握った関数から選べる", async () => {
    createKifu.mockResolvedValue({ success: true, data: NEW_KIFU });
    fetchTree.mockResolvedValueOnce({ success: true, data: TREE }).mockResolvedValue({
      success: true,
      data: {
        ...TREE,
        children: [
          ...TREE.children,
          {
            id: "new",
            name: "new.kif",
            path: NEW_KIFU,
            isDirectory: false,
            kifuInfo: { format: "kif" as const },
          },
        ],
      },
    });

    let resolveFound: (found: boolean) => void;
    const found = new Promise<boolean>((resolve) => {
      resolveFound = resolve;
    });
    render(
      <FileTreeProvider rootDir="/ws">
        <CreateThenSelect onResult={(hit) => resolveFound(hit)} />
      </FileTreeProvider>,
    );
    await act(async () => {});

    act(() => {
      screen.getByTestId("create-then-select").click();
    });

    expect(await found).toBe(true);
  });
});
