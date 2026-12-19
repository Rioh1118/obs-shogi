// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `forceReopen` を受け手が守ること。
 *
 * ツリーが握っている3つ（`activeKifuPath` / `jkfData` / `kifuFormat`）は「構文として
 * 読めた」までしか言わない。盤に載ったかは呼び出し側にしか分からないので、
 * 覆せるようにしてある。受け手が覆されなければ、盤に載せられなかった棋譜への
 * 2度目の要求が `openKifuNode` ごと飛ばされ、モーダルだけが閉じて何も起きない
 * （`failure-surfacing.md` の F-31 / 検索ヒットの経路）。
 *
 * 呼び出し側が `forceReopen` を渡すことは `usePositionHitNavigation.test.tsx` が見ている。
 * ここは受け手の側を見る。
 */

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

const WS = "/ws";
const A_KIFU = "/ws/a.kif";

const A_NODE: {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  kifuInfo: { format: "kif" | "csa" };
} = {
  id: "a1",
  name: "a.kif",
  path: A_KIFU,
  isDirectory: false,
  kifuInfo: { format: "kif" as const },
};

const TREE = {
  id: "root",
  name: "ws",
  path: WS,
  isDirectory: true,
  children: [A_NODE],
};

function Probe() {
  const { activeKifuPath, openKifuNode, selectNodeByAbsPath } = useFileTree();
  return (
    <div>
      <span data-testid="active">{activeKifuPath ?? "-"}</span>
      <button data-testid="open" onClick={() => void openKifuNode(A_NODE as never)}>
        open
      </button>
      <button
        data-testid="force"
        onClick={() => selectNodeByAbsPath(A_KIFU, { forceReopen: true })}
      >
        force
      </button>
      <button
        data-testid="skip"
        onClick={() => selectNodeByAbsPath(A_KIFU, { forceReopen: false })}
      >
        skip
      </button>
    </div>
  );
}

/** ツリーから1度開いた状態にする（`activeKifuPath` / `jkfData` / `kifuFormat` が揃う） */
async function openOnce() {
  render(
    <FileTreeProvider rootDir={WS}>
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});
  await act(async () => {
    screen.getByTestId("open").click();
  });
  expect(screen.getByTestId("active").textContent).toBe(A_KIFU);
  readKifu.mockClear();
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  fetchTree.mockResolvedValue({ success: true, data: TREE });
  readKifu.mockResolvedValue({ success: true, data: "" });
});

describe("selectNodeByAbsPath の開き直し", () => {
  it("`forceReopen: true` なら、ツリーが開いていると言っていても読み直す", async () => {
    await openOnce();

    await act(async () => {
      screen.getByTestId("force").click();
    });

    expect(readKifu).toHaveBeenCalledTimes(1);
  });

  it("`forceReopen: false` なら読み直さない", async () => {
    await openOnce();

    await act(async () => {
      screen.getByTestId("skip").click();
    });

    expect(readKifu).not.toHaveBeenCalled();
  });

  /**
   * 形式のずれでは開き直さない。
   *
   * 開き直すと中身と違う形式でパースされ、盤に正しく載っている棋譜について
   * 「棋譜を開けませんでした」が出る（`parseKifuContentToJKF` は指し手を1つも読めない本文を断る）。
   */
  it("ツリーが握る形式が節と違っても、それだけでは読み直さない", async () => {
    await openOnce();
    // 節の形式だけが違う状態を作る
    A_NODE.kifuInfo = { format: "csa" as const };

    await act(async () => {
      screen.getByTestId("skip").click();
    });

    expect(readKifu).not.toHaveBeenCalled();
    A_NODE.kifuInfo = { format: "kif" as const };
  });
});
