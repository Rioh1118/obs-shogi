// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FsError } from "@/entities/file-tree/api/error";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";
import type { Result } from "@/shared/lib/result";
import type { FileTreeContextType, FileTreeNode } from "@/entities/file-tree/model/types";

/**
 * 操作の失敗の行き先と、衝突の対話の解決を実物の provider で固定する。
 * 行き先の表は `docs/state-transitions/file-tree.md` の ※2。
 *
 * 行き先を間違えると、失敗が画面のどこにも出ないか、同じ失敗が2か所に出る。
 */

const api = vi.hoisted(() => ({
  fetchTree: vi.fn(),
  readKifu: vi.fn(),
  readText: vi.fn(),
  createKifu: vi.fn(),
  createKifuFromJkf: vi.fn(),
  importKifu: vi.fn(),
  createDir: vi.fn(),
  removeFile: vi.fn(),
  removeDir: vi.fn(),
  renameFile: vi.fn(),
  moveFile: vi.fn(),
  renameDir: vi.fn(),
  moveDir: vi.fn(),
  watchStatus: vi.fn().mockResolvedValue("pending"),
}));
const setRootDir = vi.hoisted(() => vi.fn());
const parseKifuContentToJKF = vi.hoisted(() => vi.fn());

vi.mock(
  "@/entities/file-tree/api/service",
  () => api satisfies typeof import("@/entities/file-tree/api/service"),
);

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () => ({ setRootDir }) as never,
  } satisfies typeof import("@/entities/app-config");
});

vi.mock("@/entities/kifu/api/parse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/kifu/api/parse")>();
  return { ...actual, parseKifuContentToJKF } satisfies typeof import("@/entities/kifu/api/parse");
});

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

const file = (path: string) =>
  ({
    id: path,
    name: path,
    path,
    isDirectory: false,
    kifuInfo: { format: "kif" },
  }) as FileTreeNode;
const folder = (path: string, children: FileTreeNode[] = []) =>
  ({
    id: path,
    name: path,
    path,
    isDirectory: true,
    children,
  }) as FileTreeNode;

const FILE = file("/ws/a.kif");
const DIR = folder("/ws/d");
const ROOT = folder("/ws", [FILE, DIR]);
const OPTIONS: KifuCreationOptions = {
  fileName: "a.kif",
  format: "kif",
  gameInfo: {},
  initialPosition: { preset: "HIRATE" },
};

const ok = <T,>(data: T) => ({ success: true, data });
const err = (code: FsError["code"], message = "x") => ({
  success: false,
  error: { code, message },
});

let tree: FileTreeContextType;

function Probe() {
  tree = useFileTree();
  return null;
}

async function mount() {
  render(
    <FileTreeProvider rootDir="/ws">
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});
}

async function run<T>(operation: () => Promise<T>): Promise<T> {
  let result: T | undefined;
  await act(async () => {
    result = await operation();
  });
  return result as T;
}

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
  setRootDir.mockReset();
  parseKifuContentToJKF.mockReset();
  api.fetchTree.mockResolvedValue(ok(ROOT));
});

afterEach(cleanup);

describe("失敗の行き先", () => {
  it("移動の失敗は通知へ積む", async () => {
    await mount();
    api.moveFile.mockResolvedValue(err("permission_denied"));

    const result = await run(() => tree.moveNode(FILE, "/ws/d"));

    expect(result.success).toBe(false);
    expect(tree.error).toMatchObject({ from: "operation", error: { code: "permission_denied" } });
  });

  it("作成の失敗は呼び出し側へ返し、通知へ積まない", async () => {
    await mount();
    api.createKifu.mockResolvedValue(err("permission_denied"));

    const result = await run(() => tree.createNewFile("/ws", OPTIONS));

    expect(result).toMatchObject({ success: false, error: { code: "permission_denied" } });
    expect(tree.error).toBeNull();
    expect(tree.conflict).toBeNull();
  });

  it("改名の名前の失敗は入力欄へ返し、通知へ積まない", async () => {
    await mount();
    api.renameFile.mockResolvedValue(err("extension_changed"));

    const result = await run(() => tree.renameNode(FILE, "a.csa"));

    expect(result).toMatchObject({ success: false, error: { code: "extension_changed" } });
    expect(tree.error).toBeNull();
  });

  it("改名の名前以外の失敗は通知へ積む", async () => {
    await mount();
    api.renameFile.mockResolvedValue(err("permission_denied"));

    await run(() => tree.renameNode(FILE, "b.kif"));

    expect(tree.error?.error.code).toBe("permission_denied");
  });

  it("削除の失敗は通知へ積む", async () => {
    await mount();
    api.removeFile.mockResolvedValue(err("io"));

    const result = await run(() => tree.deleteNode(FILE));

    expect(result.success).toBe(false);
    expect(tree.error?.error.code).toBe("io");
  });

  it("読み直しの失敗は操作の Err にせず、reload として積む", async () => {
    await mount();
    api.createKifu.mockResolvedValue(ok("/ws/new.kif"));
    api.fetchTree.mockResolvedValue(err("io"));

    const result = await run(() => tree.createNewFile("/ws", OPTIONS));

    expect(result).toEqual(ok("/ws/new.kif"));
    expect(tree.error).toMatchObject({ from: "reload", error: { code: "io" } });
  });

  it("読めない棋譜の失敗は kifuError へ積み、path を保つ", async () => {
    await mount();
    api.readKifu.mockResolvedValue({
      success: false,
      error: { code: "not_found", message: "x", path: "/ws/a.kif" },
    });

    const result = await run(() => tree.openKifuNode(FILE));

    expect(result.success).toBe(false);
    expect(tree.kifuError).toMatchObject({ code: "not_found", path: "/ws/a.kif" });
    expect(tree.error).toBeNull();
  });

  it("解析できない棋譜は kifu_parse_failed にして原因を残す", async () => {
    await mount();
    api.readKifu.mockResolvedValue(ok("壊れた本文"));
    parseKifuContentToJKF.mockImplementation(() => {
      throw Object.assign(new Error("読めない"), { cause: new Error("3手目") });
    });

    const result = await run(() => tree.openKifuNode(FILE));

    expect(result.success).toBe(false);
    expect(tree.kifuError).toEqual({
      code: "kifu_parse_failed",
      message: "failed to parse kifu content",
      path: FILE.path,
      cause: "読めない\n原因: 3手目",
    });
  });

  it("Error でない例外も文字列にして原因へ残す", async () => {
    await mount();
    api.readKifu.mockResolvedValue(ok("壊れた本文"));
    parseKifuContentToJKF.mockImplementation(() => {
      throw "断り";
    });

    await run(() => tree.openKifuNode(FILE));

    expect(tree.kifuError?.cause).toBe("断り");
  });

  it("形式の無いファイルは読みに行かず kifu_format_unknown を積む", async () => {
    await mount();
    const node = { ...FILE, kifuInfo: undefined };

    const result = await run(() => tree.openKifuNode(node));

    expect(result.success).toBe(false);
    expect(tree.kifuError).toMatchObject({ code: "kifu_format_unknown", path: FILE.path });
    expect(api.readKifu).not.toHaveBeenCalled();
  });
});

describe("ルートの改名", () => {
  it("設定の書き戻しが落ちたら config_write_failed を積み、衝突の対話を閉じる", async () => {
    await mount();
    api.renameDir.mockResolvedValueOnce(err("already_exists"));
    await run(() => tree.renameNode(ROOT, "x"));
    expect(tree.conflict).not.toBeNull();

    api.renameDir.mockResolvedValue(ok("/ws2"));
    setRootDir.mockResolvedValue({ success: false, error: "書けない" });
    const result = await run(() => tree.resolveConflictByRename("ws2"));

    expect(result).toMatchObject({ success: false, error: { code: "config_write_failed" } });
    expect(tree.conflict).toBeNull();
    expect(tree.error?.error).toMatchObject({ code: "config_write_failed", path: "/ws2" });
  });

  it("成功したら読み直しを起こさず setRootDir へ渡す", async () => {
    await mount();
    api.renameDir.mockResolvedValue(ok("/ws2"));
    setRootDir.mockResolvedValue({ success: true, data: undefined });
    const calls = api.fetchTree.mock.calls.length;

    const result = await run(() => tree.renameNode(ROOT, "ws2"));

    expect(result).toEqual(ok(undefined));
    expect(setRootDir).toHaveBeenCalledWith("/ws2");
    expect(api.fetchTree.mock.calls.length).toBe(calls);
  });
});

type ConflictCase = {
  name: string;
  open: () => Promise<Result<unknown, FsError>>;
  mock: (typeof api)[keyof typeof api];
  kind: string;
  args: unknown[];
  /** 別名で通ったときに返るパス。棋譜を作る操作だけが返す（呼び出し側が開くため） */
  created: string | null;
};

const CONFLICTS: ConflictCase[] = [
  {
    name: "棋譜の作成",
    open: () => tree.createNewFile("/ws", OPTIONS),
    mock: api.createKifu,
    kind: "create_file",
    args: ["/ws", { ...OPTIONS, fileName: "別名" }],
    created: "/ws/別名",
  },
  {
    name: "棋譜の取り込み",
    open: () => tree.importKifuFile("/ws", "a.kif", "  本文  "),
    mock: api.importKifu,
    kind: "import_file",
    args: ["/ws", "別名", "本文"],
    created: "/ws/別名",
  },
  {
    name: "フォルダの作成",
    open: () => tree.createNewDirectory("/ws", "d"),
    mock: api.createDir,
    kind: "create_directory",
    args: ["/ws", "別名"],
    created: null,
  },
  {
    name: "ファイルの改名",
    open: () => tree.renameNode(FILE, "b.kif"),
    mock: api.renameFile,
    kind: "rename_file",
    args: ["/ws/a.kif", "別名"],
    created: null,
  },
  {
    name: "フォルダの改名",
    open: () => tree.renameNode(DIR, "e"),
    mock: api.renameDir,
    kind: "rename_directory",
    args: ["/ws/d", "別名"],
    created: null,
  },
  {
    name: "ファイルの移動",
    open: () => tree.moveNode(FILE, "/ws/d"),
    mock: api.moveFile,
    kind: "move_file",
    args: ["/ws/a.kif", "/ws/d", "別名"],
    created: null,
  },
  {
    name: "フォルダの移動",
    open: () => tree.moveNode(DIR, "/ws/p", "d"),
    mock: api.moveDir,
    kind: "move_directory",
    args: ["/ws/d", "/ws/p", "別名"],
    created: null,
  },
];

describe.each(CONFLICTS)("衝突の解決: $name", ({ open, mock, kind, args, created }) => {
  async function openConflict() {
    await mount();
    mock.mockResolvedValueOnce(err("already_exists"));
    await run(open);
    expect(tree.conflict?.error.code).toBe("already_exists");
    expect(tree.conflict?.request.kind).toBe(kind);
    expect(tree.error).toBeNull();
    mock.mockClear();
  }

  it("通ったら対話を閉じ、棋譜を作る操作なら作ったパスを、それ以外は null を返す", async () => {
    await openConflict();
    mock.mockResolvedValue(ok("/ws/別名"));

    const result = await run(() => tree.resolveConflictByRename("  別名  "));

    expect(mock).toHaveBeenCalledWith(...args);
    expect(result).toEqual(ok(created));
    expect(tree.conflict).toBeNull();
  });

  it("名前の衝突がまた起きたら対話を開いたまま Err を返す", async () => {
    await openConflict();
    mock.mockResolvedValue(err("already_exists"));

    const result = await run(() => tree.resolveConflictByRename("別名"));

    expect(result.success).toBe(false);
    expect(tree.conflict).not.toBeNull();
  });

  it("空の名前は送らずに invalid_name_empty を返し、対話は開いたまま", async () => {
    await openConflict();

    const result = await run(() => tree.resolveConflictByRename("   "));

    expect(result).toMatchObject({ success: false, error: { code: "invalid_name_empty" } });
    expect(mock).not.toHaveBeenCalled();
    expect(tree.conflict).not.toBeNull();
    expect(tree.error).toBeNull();
  });
});

describe("衝突の対象が消えたとき", () => {
  it.each([
    ["改名", () => tree.renameNode(file("/ws/消えた.kif"), "b.kif"), api.renameFile],
    ["移動", () => tree.moveNode(file("/ws/消えた.kif"), "/ws/d"), api.moveFile],
  ] as const)("%s の対話を閉じて not_found を通知へ積む", async (_name, open, mock) => {
    await mount();
    mock.mockResolvedValueOnce(err("already_exists"));
    await run(open);

    const result = await run(() => tree.resolveConflictByRename("別名"));

    expect(result).toMatchObject({ success: false, error: { code: "not_found" } });
    expect(tree.conflict).toBeNull();
    expect(tree.error?.error).toMatchObject({ code: "not_found", path: "/ws/消えた.kif" });
  });
});

describe("衝突が無いとき", () => {
  it("resolveConflictByRename は何もせず Ok(null) を返す（作ったものは無い）", async () => {
    await mount();

    expect(await run(() => tree.resolveConflictByRename("x"))).toEqual(ok(null));
  });
});

/** 名前を選び直すのは呼び出し側（対局の記録の書き手）なので、ツリーは対話も通知も出さない */
describe("記録先の棋譜を作る", () => {
  const JKF = { header: {}, moves: [{}] };

  it("作ってツリーを読み直し、作ったパスを返す", async () => {
    await mount();
    api.createKifuFromJkf.mockResolvedValue(ok("/ws/対局/g.kif"));
    api.fetchTree.mockClear();

    const result = await run(() => tree.createRecordFile("/ws/対局", "g.kif", JKF));

    expect(result).toMatchObject(ok({ path: "/ws/対局/g.kif" }));
    expect(api.createKifuFromJkf).toHaveBeenCalledWith("/ws/対局", "g.kif", JKF);
    expect(api.fetchTree).toHaveBeenCalled();
  });

  /** 対局はファイルができた時点で始める。読み直しは棋譜の数に比例して伸びる */
  it("ツリーの読み直しを待たずに返り、読み直しが終わると listed が解ける", async () => {
    await mount();
    api.createKifuFromJkf.mockResolvedValue(ok("/ws/対局/g.kif"));
    const RECORDED = folder("/ws", [FILE, DIR, folder("/ws/対局", [file("/ws/対局/g.kif")])]);
    let finishFetch = () => {};
    api.fetchTree.mockReturnValue(
      new Promise((resolve) => {
        finishFetch = () => resolve(ok(RECORDED));
      }),
    );

    const result = await run(() => tree.createRecordFile("/ws/対局", "g.kif", JKF));
    if (!result.success) throw new Error("作れなかった");
    let listed = false;
    void result.data.listed.then(() => {
      listed = true;
    });
    await act(async () => {});
    expect(listed).toBe(false);

    await run(async () => {
      finishFetch();
      await result.data.listed;
    });
    expect(listed).toBe(true);
    expect(tree.fileTree).toBe(RECORDED);
  });

  it("同じ名前があれば、衝突の対話を出さずに返す", async () => {
    await mount();
    api.createKifuFromJkf.mockResolvedValue(err("already_exists"));

    const result = await run(() => tree.createRecordFile("/ws/対局", "g.kif", JKF));

    expect(result).toMatchObject({ success: false, error: { code: "already_exists" } });
    expect(tree.conflict).toBeNull();
    expect(tree.error).toBeNull();
  });

  it("フォルダが無ければ作ってから作る", async () => {
    await mount();
    api.createKifuFromJkf
      .mockResolvedValueOnce(err("not_found"))
      .mockResolvedValueOnce(ok("/ws/対局/g.kif"));
    api.createDir.mockResolvedValue(ok("/ws/対局"));

    const result = await run(() => tree.createRecordFile("/ws/対局", "g.kif", JKF));

    expect(api.createDir).toHaveBeenCalledWith("/ws", "対局");
    expect(result).toMatchObject(ok({ path: "/ws/対局/g.kif" }));
  });

  /** ツリーの操作に続かずに呼ばれる（`refreshFromOutside` と同じ扱い） */
  it("読み直しても、開いている改名の入力欄を新しい木の同じ行に残す", async () => {
    await mount();
    act(() => {
      tree.startInlineRename(FILE);
    });
    // 走査のたびに節の id は振り直される
    const renewed = { ...file("/ws/a.kif"), id: "a-renewed" } as FileTreeNode;
    api.fetchTree.mockResolvedValue(ok(folder("/ws", [renewed, DIR])));
    api.createKifuFromJkf.mockResolvedValue(ok("/ws/対局/g.kif"));

    await run(async () => {
      const created = await tree.createRecordFile("/ws/対局", "g.kif", JKF);
      if (created.success) await created.data.listed;
    });

    expect(tree.renamingPath).toBe("/ws/a.kif");
  });

  it("読み直しても、出ている通知を消さない", async () => {
    await mount();
    act(() => {
      tree.pushError({ code: "io", message: "x" });
    });
    api.createKifuFromJkf.mockResolvedValue(ok("/ws/対局/g.kif"));

    await run(async () => {
      const created = await tree.createRecordFile("/ws/対局", "g.kif", JKF);
      if (created.success) await created.data.listed;
    });

    expect(tree.error).toMatchObject({ error: { code: "io" } });
  });

  it("フォルダの位置にファイルがあれば、名前の衝突と別の失敗で返す", async () => {
    await mount();
    api.createKifuFromJkf.mockResolvedValue(err("not_found"));
    api.createDir.mockResolvedValue(err("already_exists"));

    const result = await run(() => tree.createRecordFile("/ws/対局", "g.kif", JKF));

    expect(result).toMatchObject({ success: false, error: { code: "invalid_type" } });
  });

  it("フォルダを作れなければ、その失敗を返して通知へ積まない", async () => {
    await mount();
    api.createKifuFromJkf.mockResolvedValue(err("not_found"));
    api.createDir.mockResolvedValue(err("permission_denied"));

    const result = await run(() => tree.createRecordFile("/ws/対局", "g.kif", JKF));

    expect(result).toMatchObject({ success: false, error: { code: "permission_denied" } });
    expect(api.createKifuFromJkf).toHaveBeenCalledTimes(1);
    expect(tree.error).toBeNull();
  });
});

/** 対局を始められなかったときに、押した時に作った記録先を消す */
describe("記録先の棋譜を消す", () => {
  const RECORD = file("/ws/対局/g.kif");
  const WITH_RECORD = folder("/ws", [FILE, DIR, folder("/ws/対局", [RECORD])]);
  const JKF = { header: {}, moves: [{}] };

  async function openRecord() {
    api.fetchTree.mockResolvedValue(ok(WITH_RECORD));
    await mount();
    api.readKifu.mockResolvedValue(ok("本文"));
    parseKifuContentToJKF.mockReturnValue(JKF);
    act(() => {
      tree.selectNodeByAbsPath(RECORD.path, { forceReopen: false });
    });
    await act(async () => {});
    expect(tree.activeKifuPath).toBe(RECORD.path);
    api.readKifu.mockClear();
  }

  it("盤が記録先を開いていれば、戻す先を開いてから消す", async () => {
    await openRecord();
    const order: string[] = [];
    api.readKifu.mockImplementation(async (node: FileTreeNode) => {
      order.push(`open ${node.path}`);
      return ok("本文");
    });
    api.removeFile.mockImplementation(async (path: string) => {
      order.push(`remove ${path}`);
      return ok(undefined);
    });

    const result = await run(() => tree.discardRecordFile(RECORD.path, FILE.path));

    expect(result.success).toBe(true);
    expect(order).toEqual([`open ${FILE.path}`, `remove ${RECORD.path}`]);
    expect(tree.activeKifuPath).toBe(FILE.path);
    expect(tree.selectedNode?.path).toBe(FILE.path);
  });

  it("戻す先が無ければ、棋譜を閉じてから消す", async () => {
    await openRecord();
    api.removeFile.mockResolvedValue(ok(undefined));

    await run(() => tree.discardRecordFile(RECORD.path, null));

    expect(tree.activeKifuPath).toBeNull();
    expect(tree.selectedNode).toBeNull();
    expect(api.removeFile).toHaveBeenCalledWith(RECORD.path);
  });

  it("盤が別の棋譜を開いていれば、盤はそのまま", async () => {
    api.fetchTree.mockResolvedValue(ok(WITH_RECORD));
    await mount();
    api.readKifu.mockResolvedValue(ok("本文"));
    parseKifuContentToJKF.mockReturnValue(JKF);
    await run(() => tree.openKifuNode(FILE));
    api.readKifu.mockClear();
    api.removeFile.mockResolvedValue(ok(undefined));

    await run(() => tree.discardRecordFile(RECORD.path, null));

    expect(tree.activeKifuPath).toBe(FILE.path);
    expect(api.readKifu).not.toHaveBeenCalled();
  });

  it("記録先を開いた後に利用者が別の棋譜を選び、読んでいる最中なら、盤はその棋譜へ向かうまま", async () => {
    await openRecord();
    api.readKifu.mockImplementation(() => new Promise(() => {}));
    act(() => {
      tree.selectNodeByAbsPath(FILE.path, { forceReopen: false });
    });
    api.removeFile.mockResolvedValue(ok(undefined));

    await run(() => tree.discardRecordFile(RECORD.path, DIR.path));

    expect(api.readKifu).toHaveBeenCalledTimes(1);
    expect(tree.selectedNode?.path).toBe(FILE.path);
    // 閉じると、読み終えるまで盤がようこそ画面を通る
    expect(tree.activeKifuPath).not.toBeNull();
    expect(api.removeFile).toHaveBeenCalledWith(RECORD.path);
  });

  it("既に無ければ、消せたことにする", async () => {
    await mount();
    api.removeFile.mockResolvedValue(err("not_found"));

    const result = await run(() => tree.discardRecordFile(RECORD.path, null));

    expect(result.success).toBe(true);
  });

  it("消せなければ、その失敗を返して通知へ積まない", async () => {
    await mount();
    api.removeFile.mockResolvedValue(err("permission_denied"));

    const result = await run(() => tree.discardRecordFile(RECORD.path, null));

    expect(result).toMatchObject({ success: false, error: { code: "permission_denied" } });
    expect(tree.error).toBeNull();
  });
});
