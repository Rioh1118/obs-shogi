// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 指し手を1つも読めない本文の棋譜を、ツリーから開かない。
 *
 * 開くと盤は開始局面になり、1手指したときの保存が元のファイルを1手の棋譜で上書きする。
 * 保存先は `activeKifuPath` なので、それが動かず断りが出ればファイルは書き換わらない。
 * パーサはモックしない。0手の本文を断るのはパーサの中の判定だから。
 */

const fetchTree = vi.fn();
const readKifu = vi.fn();

vi.mock(
  "@/entities/file-tree/api/service",
  () =>
    ({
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
    }) satisfies typeof import("@/entities/file-tree/api/service"),
);

vi.mock(
  "@/entities/app-config",
  async (importOriginal) =>
    ({
      ...(await importOriginal<typeof import("@/entities/app-config")>()),
      useAppConfig: () => ({ setRootDir: vi.fn().mockResolvedValue({ success: true }) }) as never,
    }) satisfies typeof import("@/entities/app-config"),
);

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

const kifuNode = (name: string) => ({
  id: name,
  name,
  path: `/ws/${name}`,
  isDirectory: false,
  kifuInfo: { format: "kif" as const },
});

const PLAYED = kifuNode("played.kif");
const BROKEN = kifuNode("broken.kif");
const CREATED = kifuNode("created.kif");

const CONTENT: Record<string, string> = {
  [PLAYED.path]: "手合割：平手\n手数----指手---------消費時間--\n   1 ７六歩(77)\n",
  [BROKEN.path]: "hello world\n",
  [CREATED.path]: "手合割：平手\n手数----指手---------消費時間--\n",
};

function Probe() {
  const { activeKifuPath, selectedNode, kifuError, selectNode, openKifuNode } = useFileTree();
  const open = (node: typeof PLAYED) => () => {
    selectNode(node as never);
    void openKifuNode(node as never); // async-result-ignored: FileNode と同じく投げっぱなしにする
  };
  return (
    <div>
      <span data-testid="active">{activeKifuPath ?? "-"}</span>
      <span data-testid="selected">{selectedNode?.path ?? "-"}</span>
      <span data-testid="kifu-error">
        {kifuError ? `${kifuError.code} ${kifuError.cause}` : "-"}
      </span>
      {[PLAYED, BROKEN, CREATED].map((node) => (
        <button key={node.id} data-testid={`open-${node.id}`} onClick={open(node)}>
          {node.name}
        </button>
      ))}
    </div>
  );
}

const click = async (testId: string) => {
  await act(async () => {
    screen.getByTestId(testId).click();
  });
};

const shows = (testId: string) => screen.getByTestId(testId).textContent;

afterEach(cleanup);

beforeEach(async () => {
  vi.clearAllMocks();
  fetchTree.mockResolvedValue({
    success: true,
    data: {
      id: "root",
      name: "ws",
      path: "/ws",
      isDirectory: true,
      children: [PLAYED, BROKEN, CREATED],
    },
  });
  readKifu.mockImplementation((node: { path: string }) =>
    Promise.resolve({ success: true, data: CONTENT[node.path] }),
  );
  render(
    <FileTreeProvider rootDir="/ws">
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});
});

describe("指し手を1つも読めない本文の棋譜を開いたとき", () => {
  it("断りを出し、盤と選択は開いていた棋譜のまま", async () => {
    await click(`open-${PLAYED.id}`);
    expect(shows("active")).toBe(PLAYED.path);

    await click(`open-${BROKEN.id}`);

    expect(shows("kifu-error")).toMatch(/^kifu_parse_failed .*1行目「hello world」/);
    expect(shows("active")).toBe(PLAYED.path);
    expect(shows("selected")).toBe(PLAYED.path);
  });

  it("作成した直後の0手の棋譜は開く", async () => {
    await click(`open-${CREATED.id}`);

    expect(shows("kifu-error")).toBe("-");
    expect(shows("active")).toBe(CREATED.path);
  });
});
