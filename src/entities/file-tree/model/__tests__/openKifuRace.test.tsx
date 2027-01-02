// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchTree = vi.fn();
const readKifu = vi.fn();
const parseKifu = vi.fn();
const removeFile = vi.fn();

vi.mock("@/entities/file-tree/api/service", () => ({
  fetchTree: (...a: unknown[]) => fetchTree(...a),
  readKifu: (...a: unknown[]) => readKifu(...a),
  readText: vi.fn(),
  createKifu: vi.fn(),
  createKifuFromJkf: vi.fn(),
  importKifu: vi.fn(),
  createDir: vi.fn(),
  removeFile: (...a: unknown[]) => removeFile(...a),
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
  parseKifu: (...a: unknown[]) => parseKifu(...a),
}));

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

const A_KIFU = "/ws/a.kif";
const B_KIFU = "/ws/b.kif";
const C_KIFU = "/ws/c.kif";

const A_NODE = {
  id: "a",
  name: "a.kif",
  path: A_KIFU,
  isDirectory: false,
  kifuInfo: { format: "kif" as const },
};

const B_NODE = { ...A_NODE, id: "b", name: "b.kif", path: B_KIFU };
const C_NODE = { ...A_NODE, id: "c", name: "c.kif", path: C_KIFU };

const TREE = {
  id: "root",
  name: "ws",
  path: "/ws",
  isDirectory: true,
  children: [A_NODE, B_NODE, C_NODE],
};

function Probe() {
  const { activeKifuPath, selectedNode, kifuError, selectNode, openKifuNode, deleteNode } =
    useFileTree();
  const click = (node: typeof A_NODE) => () => {
    const canSkipReopen = activeKifuPath === node.path;
    selectNode(node as never);
    if (!canSkipReopen) {
      void openKifuNode(node as never); // async-result-ignored: FileNode と同じく、結果を使用しない
    }
  };
  return (
    <div>
      <span data-testid="active">{activeKifuPath ?? "-"}</span>
      <span data-testid="selected">{selectedNode?.path ?? "-"}</span>
      <span data-testid="kifu-error">{kifuError?.code ?? "-"}</span>
      <button data-testid="open-a" onClick={click(A_NODE)}>
        a
      </button>
      <button data-testid="open-b" onClick={click(B_NODE)}>
        b
      </button>
      <button data-testid="open-c" onClick={click(C_NODE)}>
        c
      </button>
      <button
        data-testid="delete-b"
        onClick={() => void deleteNode(B_NODE as never)} // async-result-ignored: 失敗は deleteNode が state に設定する
      >
        delete b
      </button>
    </div>
  );
}

function deferReadKifu() {
  const pending = new Map<string, (result: unknown) => void>();
  readKifu.mockImplementation(
    (node: { path: string }) =>
      new Promise((resolve) => {
        pending.set(node.path, resolve as (result: unknown) => void);
      }),
  );
  return async (path: string, result: unknown) => {
    await act(async () => {
      pending.get(path)!(result);
      await Promise.resolve();
    });
  };
}

const ok = (content: string) => ({ success: true, data: content });
const denied = (path: string) => ({
  success: false,
  error: { code: "permission_denied", message: "denied", path },
});

async function renderTree() {
  render(
    <FileTreeProvider rootDir="/ws">
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});
}

const click = async (testId: string) => {
  await act(async () => {
    screen.getByTestId(testId).click();
  });
};

const shows = (testId: string) => screen.getByTestId(testId).textContent;

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  fetchTree.mockResolvedValue({ success: true, data: TREE });
  parseKifu.mockImplementation((content: string) => ({ header: { source: content }, moves: [] }));
});

describe("続けて棋譜を開いたとき", () => {
  it("先にクリックした棋譜が後から返っても、盤は最後に選んだ棋譜のまま", async () => {
    const resolveRead = deferReadKifu();
    await renderTree();

    await click("open-a");
    await click("open-b");

    await resolveRead(B_KIFU, ok("b"));
    expect(shows("active")).toBe(B_KIFU);

    await resolveRead(A_KIFU, ok("a"));

    expect(shows("active")).toBe(B_KIFU);
    expect(shows("selected")).toBe(B_KIFU);
  });

  it.each([
    { order: "先の読み取りが先に完了する", resolved: [0, 1] },
    { order: "先の読み取りが後に完了する", resolved: [1, 0] },
  ])("同じ棋譜を2回開くと、後の読み取りの内容だけを開く: $order", async ({ resolved }) => {
    const reads: ((result: unknown) => void)[] = [];
    readKifu.mockImplementation(() => new Promise((resolve) => reads.push(resolve)));
    await renderTree();
    await click("open-a");
    await click("open-a");

    for (const index of resolved) {
      await act(async () => reads[index](ok(`read-${index}`)));
    }

    expect(shows("active")).toBe(A_KIFU);
    expect(parseKifu.mock.calls.map(([content]) => content)).toEqual(["read-1"]);
  });

  it("先にクリックした棋譜の失敗は、後から返っても断りに出さない", async () => {
    const resolveRead = deferReadKifu();
    await renderTree();

    await click("open-a");
    await click("open-b");

    await resolveRead(B_KIFU, ok("b"));
    await resolveRead(A_KIFU, denied(A_KIFU));

    expect(shows("active")).toBe(B_KIFU);
    expect(shows("selected")).toBe(B_KIFU);
    expect(shows("kifu-error")).toBe("-");
  });

  it("先にクリックした棋譜のパース失敗も、後から返ったなら断りに出さない", async () => {
    const resolveRead = deferReadKifu();
    parseKifu.mockImplementation((content: string) => {
      if (content === "a") throw new Error("壊れている");
      return { header: { source: content }, moves: [] };
    });
    await renderTree();

    await click("open-a");
    await click("open-b");

    await resolveRead(B_KIFU, ok("b"));
    await resolveRead(A_KIFU, ok("a"));

    expect(shows("active")).toBe(B_KIFU);
    expect(shows("kifu-error")).toBe("-");
  });

  it("後から始めた読み出しが先に始めたものより遅く返っても、盤はそれを載せる", async () => {
    const resolveRead = deferReadKifu();
    await renderTree();

    await click("open-a");
    await click("open-b");

    await resolveRead(A_KIFU, ok("a"));
    await resolveRead(B_KIFU, ok("b"));

    expect(shows("active")).toBe(B_KIFU);
    expect(shows("selected")).toBe(B_KIFU);
  });

  it("捨てた要求の失敗は、新しい要求が返るまでの間も断りに出さない", async () => {
    const resolveRead = deferReadKifu();
    await renderTree();

    await click("open-a");
    await click("open-b");

    await resolveRead(A_KIFU, denied(A_KIFU));
    expect(shows("kifu-error")).toBe("-");
    expect(shows("active")).toBe("-");

    await resolveRead(B_KIFU, ok("b"));

    expect(shows("active")).toBe(B_KIFU);
    expect(shows("selected")).toBe(B_KIFU);
  });

  it("読み込み中に盤に載っている棋譜へ戻ると、飛行中の読み出しは載らない", async () => {
    const resolveRead = deferReadKifu();
    await renderTree();

    await click("open-a");
    await resolveRead(A_KIFU, ok("a"));
    expect(shows("active")).toBe(A_KIFU);

    await click("open-b");
    await click("open-a");

    await resolveRead(B_KIFU, ok("b"));

    expect(shows("active")).toBe(A_KIFU);
    expect(shows("selected")).toBe(A_KIFU);
  });

  it("読み込み中に消したファイルは、読み出しが返っても盤に載らない", async () => {
    const resolveRead = deferReadKifu();
    removeFile.mockResolvedValue({ success: true, data: undefined });
    await renderTree();

    await click("open-a");
    await resolveRead(A_KIFU, ok("a"));

    await click("open-b");
    await click("delete-b");

    await resolveRead(B_KIFU, ok("b"));

    expect(shows("active")).toBe(A_KIFU);
    expect(shows("selected")).toBe("-");
  });

  it("新しい要求が失敗したら、選択は盤に載っている棋譜へ戻る", async () => {
    const resolveRead = deferReadKifu();
    await renderTree();

    await click("open-c");
    await resolveRead(C_KIFU, ok("c"));

    await click("open-a");
    await click("open-b");

    await resolveRead(B_KIFU, denied(B_KIFU));
    expect(shows("selected")).toBe(C_KIFU);
    expect(shows("kifu-error")).toBe("permission_denied");

    await resolveRead(A_KIFU, ok("a"));

    expect(shows("active")).toBe(C_KIFU);
    expect(shows("selected")).toBe(C_KIFU);
  });
});
