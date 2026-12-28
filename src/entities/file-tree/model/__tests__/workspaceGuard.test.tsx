// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchTree = vi.fn();
const readKifu = vi.fn();

vi.mock("@/entities/file-tree/api/service", () => ({
  fetchTree: (...a: unknown[]) => fetchTree(...a),
  readKifu: (...a: unknown[]) => readKifu(...a),
  readText: vi.fn(),
  createKifu: vi.fn(),
  createKifuFromJkf: vi.fn(),
  importKifu: vi.fn(),
  createDir: vi.fn(),
  removeFile: vi.fn(),
  removeDir: vi.fn(),
  renameFile: vi.fn(),
  renameDir: vi.fn(),
  moveFile: vi.fn(),
  moveDir: vi.fn(),
  watchStatus: vi.fn().mockResolvedValue("pending"),
}));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ setRootDir: vi.fn().mockResolvedValue({ success: true }) }),
}));

vi.mock("@/entities/kifu/api/parse", () => ({
  parseKifuContentToJKF: () => ({ header: {}, moves: [{}] }),
}));

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

const WS_A = "/ws/A";
const WS_B = "/ws/B";
const A_KIFU = "/ws/A/a.kif";

const A_NODE = {
  id: "a1",
  name: "a.kif",
  path: A_KIFU,
  isDirectory: false,
  kifuInfo: { format: "kif" as const },
};

const TREE_A = {
  id: "rootA",
  name: "A",
  path: WS_A,
  isDirectory: true,
  children: [A_NODE],
};

function Probe() {
  const { activeKifuPath, openKifuNode } = useFileTree();
  return (
    <div>
      <span data-testid="active">{activeKifuPath ?? "-"}</span>
      <button data-testid="open-a" onClick={() => void openKifuNode(A_NODE as never)}>
        open
      </button>
    </div>
  );
}

async function openKifuInWorkspaceA() {
  const view = render(
    <FileTreeProvider rootDir={WS_A}>
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});
  await act(async () => {
    screen.getByTestId("open-a").click();
  });
  expect(screen.getByTestId("active").textContent).toBe(A_KIFU);
  return view;
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  fetchTree.mockResolvedValue({ success: true, data: TREE_A });
  readKifu.mockResolvedValue({ success: true, data: "" });
});

describe("ワークスペースを変えたときの棋譜", () => {
  it("新しいルートの外に出た棋譜は、ツリーの取得が失敗しても閉じる", async () => {
    const view = await openKifuInWorkspaceA();

    fetchTree.mockResolvedValue({
      success: false,
      error: { code: "permission_denied", message: "denied", path: WS_B },
    });

    await act(async () => {
      view.rerender(
        <FileTreeProvider rootDir={WS_B}>
          <Probe />
        </FileTreeProvider>,
      );
    });

    expect(screen.getByTestId("active").textContent).toBe("-");
  });

  it("新しいルートが前のルートの親なら、棋譜は開いたまま", async () => {
    const view = await openKifuInWorkspaceA();

    fetchTree.mockResolvedValue({
      success: true,
      data: { ...TREE_A, id: "rootWs", name: "ws", path: "/ws", children: [TREE_A] },
    });

    await act(async () => {
      view.rerender(
        <FileTreeProvider rootDir="/ws">
          <Probe />
        </FileTreeProvider>,
      );
    });

    expect(screen.getByTestId("active").textContent).toBe(A_KIFU);
  });

  it("ルートが変わったら、飛行中の読み出しは返っても開かない", async () => {
    const opened: string[] = [];

    function RecordingProbe() {
      const { activeKifuPath, openKifuNode } = useFileTree();
      opened.push(activeKifuPath ?? "-");
      return (
        <button data-testid="open-a" onClick={() => void openKifuNode(A_NODE as never)}>
          open
        </button>
      );
    }

    let finishRead: (result: unknown) => void = () => {};
    readKifu.mockImplementation(() => new Promise((resolve) => (finishRead = resolve)));

    const view = render(
      <FileTreeProvider rootDir={WS_A}>
        <RecordingProbe />
      </FileTreeProvider>,
    );
    await act(async () => {});
    await act(async () => {
      screen.getByTestId("open-a").click();
    });

    fetchTree.mockResolvedValue({
      success: true,
      data: {
        id: "rootB",
        name: "B",
        path: WS_B,
        isDirectory: true,
        children: [],
      },
    });
    await act(async () => {
      view.rerender(
        <FileTreeProvider rootDir={WS_B}>
          <RecordingProbe />
        </FileTreeProvider>,
      );
    });

    opened.length = 0;
    await act(async () => {
      finishRead({ success: true, data: "" });
      await Promise.resolve();
    });

    expect(opened, "ルートの外の棋譜が一瞬でも開いている").not.toContain(A_KIFU);
  });

  it("名前の先頭が一致するだけの兄弟ディレクトリは、中に入っていない", async () => {
    const AB_KIFU = "/ws/AB/x.kif";
    const AB_NODE = { ...A_NODE, id: "ab1", name: "x.kif", path: AB_KIFU };
    fetchTree.mockResolvedValue({
      success: true,
      data: { ...TREE_A, id: "rootAB", name: "AB", path: "/ws/AB", children: [AB_NODE] },
    });

    function AbProbe() {
      const { activeKifuPath, openKifuNode } = useFileTree();
      return (
        <div>
          <span data-testid="active">{activeKifuPath ?? "-"}</span>
          <button data-testid="open-ab" onClick={() => void openKifuNode(AB_NODE as never)}>
            open
          </button>
        </div>
      );
    }

    const view = render(
      <FileTreeProvider rootDir="/ws/AB">
        <AbProbe />
      </FileTreeProvider>,
    );
    await act(async () => {});
    await act(async () => {
      screen.getByTestId("open-ab").click();
    });
    expect(screen.getByTestId("active").textContent).toBe(AB_KIFU);

    fetchTree.mockResolvedValue({
      success: false,
      error: { code: "permission_denied", message: "denied", path: WS_A },
    });
    await act(async () => {
      view.rerender(
        <FileTreeProvider rootDir={WS_A}>
          <AbProbe />
        </FileTreeProvider>,
      );
    });

    expect(screen.getByTestId("active").textContent).toBe("-");
  });
});
