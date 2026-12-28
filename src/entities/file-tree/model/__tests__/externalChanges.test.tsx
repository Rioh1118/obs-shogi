// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchTree = vi.fn();
const renameFile = vi.fn();
const renameDir = vi.fn();
const readKifu = vi.fn();
const watchStatus = vi.fn();

vi.mock("@/entities/file-tree/api/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree/api/service")>();
  const mocked = {
    ...actual,
    fetchTree: ((...a: unknown[]) => fetchTree(...a)) as typeof actual.fetchTree,
    renameFile: ((...a: unknown[]) => renameFile(...a)) as typeof actual.renameFile,
    renameDir: ((...a: unknown[]) => renameDir(...a)) as typeof actual.renameDir,
    readKifu: ((...a: unknown[]) => readKifu(...a)) as typeof actual.readKifu,
    watchStatus: ((...a: unknown[]) => watchStatus(...a)) as typeof actual.watchStatus,
  };
  return mocked satisfies typeof import("@/entities/file-tree/api/service");
});

let notifyChange: () => void = () => {};
let notifyFocus: () => void = () => {};
let notifyWatchChange: () => void = () => {};
vi.mock("@/entities/file-tree/api/events", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree/api/events")>();
  const mocked = {
    ...actual,
    listenWorkspaceChanges: (
      onChange: () => void,
      onFocus: () => void,
      onWatchChange: () => void,
    ) => {
      notifyChange = onChange;
      notifyFocus = onFocus;
      notifyWatchChange = onWatchChange;
      return Promise.resolve(() => {});
    },
  };
  return mocked satisfies typeof import("@/entities/file-tree/api/events");
});

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => ({
      setRootDir: vi.fn().mockResolvedValue({ success: true }),
    })) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

vi.mock("@/entities/kifu/api/parse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/kifu/api/parse")>();
  const mocked = {
    ...actual,
    parseKifuContentToJKF: (() => ({
      header: {},
      moves: [],
    })) as unknown as typeof actual.parseKifuContentToJKF,
  };
  return mocked satisfies typeof import("@/entities/kifu/api/parse");
});

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

type Node = {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  children?: Node[];
  kifuInfo?: { format: "kif" };
  lastModified?: Date;
};

const kifu = (id: string, path: string, extra: Partial<Node> = {}): Node => ({
  id,
  name: path.split("/").pop()!,
  path,
  isDirectory: false,
  kifuInfo: { format: "kif" },
  ...extra,
});

let scan = 0;
function tree(...files: string[]): Node {
  scan += 1;
  return {
    id: `root-${scan}`,
    name: "ws",
    path: "/ws",
    isDirectory: true,
    children: [
      {
        id: `dir-${scan}`,
        name: "D",
        path: "/ws/D",
        isDirectory: true,
        children: files.map((p) => kifu(`${p}-${scan}`, p)),
      },
    ],
  };
}

function deferred<T>() {
  let resolve: (v: T) => void = () => {};
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const ok = <T,>(data: T) => ({ success: true as const, data });

let renders = 0;

function Probe() {
  const ctx = useFileTree();
  renders += 1;
  const paths: string[] = [];
  const walk = (n: Node) => {
    paths.push(n.path);
    n.children?.forEach(walk);
  };
  if (ctx.fileTree) walk(ctx.fileTree as Node);
  const find = (p: string) => {
    let hit: Node | null = null;
    const go = (n: Node) => {
      if (n.path === p) hit = n;
      n.children?.forEach(go);
    };
    if (ctx.fileTree) go(ctx.fileTree as Node);
    return hit as never;
  };
  const renaming = paths.find((p) => find(p) && p === ctx.renamingPath);
  return (
    <div>
      <span data-testid="paths">{paths.join(",")}</span>
      <span data-testid="active">{ctx.activeKifuPath ?? "-"}</span>
      <span data-testid="selected">{ctx.selectedNode?.path ?? "-"}</span>
      <span data-testid="expanded">{[...ctx.expandedNodes].join(",")}</span>
      <span data-testid="error">
        {ctx.error ? `${ctx.error.from}:${ctx.error.error.code}` : "-"}
      </span>
      <span data-testid="loading">{String(ctx.isLoading)}</span>
      <span data-testid="renaming">{renaming ?? "-"}</span>
      <span data-testid="watch">{ctx.watchStatus}</span>
      <button
        data-testid="open-a"
        onClick={() => void ctx.selectNodeByAbsPath("/ws/D/a.kif", { forceReopen: true })}
      />
      <button data-testid="expand-d" onClick={() => ctx.toggleNode("/ws/D")} />
      <button
        data-testid="start-rename-a"
        onClick={() => ctx.startInlineRename(find("/ws/D/a.kif"))}
      />
      <button
        data-testid="rename-a"
        onClick={() => void ctx.renameNode(find("/ws/D/a.kif"), "z.kif")}
      />
      <button data-testid="menu-a" onClick={() => ctx.openContextMenu(find("/ws/D/a.kif"), 0, 0)} />
      <button
        data-testid="rename-from-menu"
        onClick={() => ctx.menu && ctx.startInlineRename(ctx.menu.node)}
      />
      <button data-testid="select-a" onClick={() => ctx.selectNode(find("/ws/D/a.kif"))} />
      <button data-testid="rename-root" onClick={() => void ctx.renameNode(find("/ws"), "ws2")} />
      <button
        data-testid="push-error"
        onClick={() => ctx.pushError({ code: "permission_denied", message: "x" } as never)}
      />
    </div>
  );
}

const text = (id: string) => screen.getByTestId(id).textContent;

async function mount(initial: Node) {
  fetchTree.mockResolvedValueOnce(ok(initial));
  render(
    <FileTreeProvider rootDir="/ws">
      <Probe />
    </FileTreeProvider>,
  );
  await act(async () => {});
}

async function notify(next: Node | ReturnType<typeof deferred>["promise"]) {
  fetchTree.mockReturnValueOnce(next instanceof Promise ? next : Promise.resolve(ok(next)));
  await act(async () => {
    notifyChange();
  });
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  renders = 0;
  readKifu.mockResolvedValue(ok(""));
  watchStatus.mockResolvedValue("pending");
});

describe("フォーカスが戻ったときの取り直し", () => {
  it("監視が動いていれば取り直さない", async () => {
    await mount(tree("/ws/D/a.kif"));
    watchStatus.mockResolvedValue("watching");
    fetchTree.mockClear();

    await act(async () => {
      notifyFocus();
    });

    expect(watchStatus).toHaveBeenCalledWith("/ws");
    expect(fetchTree).not.toHaveBeenCalled();
  });

  it("監視が止まっていれば取り直し、外で足した棋譜が出る", async () => {
    await mount(tree("/ws/D/a.kif"));
    watchStatus.mockResolvedValue("lost");
    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/a.kif", "/ws/D/b.kif")));

    await act(async () => {
      notifyFocus();
    });

    expect(text("paths")).toContain("/ws/D/b.kif");
  });
});

describe("監視の具合", () => {
  it("監視を作れなかったルートを開くと、`lost` を受け取る", async () => {
    watchStatus.mockResolvedValue("lost");
    await mount(tree("/ws/D/a.kif"));

    expect(watchStatus).toHaveBeenCalledWith("/ws");
    expect(text("watch")).toBe("lost");
  });

  it("監視がエラーを返した合図で聞き直し、`lost` になる", async () => {
    watchStatus.mockResolvedValue("watching");
    await mount(tree("/ws/D/a.kif"));
    expect(text("watch")).toBe("watching");

    watchStatus.mockResolvedValue("lost");
    await act(async () => {
      notifyWatchChange();
    });

    expect(text("watch")).toBe("lost");
  });

  it("ワークスペースを変えたら、新しいルートの答えが返るまで前のルートの `lost` を出さない", async () => {
    watchStatus.mockResolvedValue("lost");
    fetchTree.mockResolvedValue(ok(tree("/ws/D/a.kif")));
    const view = render(
      <FileTreeProvider rootDir="/ws">
        <Probe />
      </FileTreeProvider>,
    );
    await act(async () => {});
    expect(text("watch")).toBe("lost");

    watchStatus.mockReturnValue(deferred<string>().promise);
    await act(async () => {
      view.rerender(
        <FileTreeProvider rootDir="/ws2">
          <Probe />
        </FileTreeProvider>,
      );
    });

    expect(text("watch")).toBe("pending");
  });

  it("前に聞いた答えが後から返っても、新しい答えを上書きしない", async () => {
    const late = deferred<string>();
    watchStatus.mockReturnValueOnce(late.promise);
    await mount(tree("/ws/D/a.kif"));

    watchStatus.mockResolvedValue("lost");
    await act(async () => {
      notifyWatchChange();
    });
    await act(async () => {
      late.resolve("watching");
    });

    expect(text("watch")).toBe("lost");
  });
});

describe("外の変更を受けた取り直し", () => {
  it("合図でツリーを取り直し、外で足した棋譜が出る", async () => {
    await mount(tree("/ws/D/a.kif"));
    await notify(tree("/ws/D/a.kif", "/ws/D/b.kif"));
    expect(text("paths")).toContain("/ws/D/b.kif");
  });

  it("選んだ棋譜・開いている棋譜・開いたフォルダを保つ", async () => {
    await mount(tree("/ws/D/a.kif"));
    await act(async () => {
      screen.getByTestId("expand-d").click();
      screen.getByTestId("open-a").click();
    });
    expect(text("active")).toBe("/ws/D/a.kif");

    await notify(tree("/ws/D/a.kif", "/ws/D/b.kif"));

    expect(text("selected")).toBe("/ws/D/a.kif");
    expect(text("active")).toBe("/ws/D/a.kif");
    expect(text("expanded")).toContain("/ws/D");
  });

  it("出ている失敗の通知を消さず、読み込み中にもしない", async () => {
    await mount(tree("/ws/D/a.kif"));
    await act(async () => {
      screen.getByTestId("push-error").click();
    });
    const pending = deferred<unknown>();
    await notify(pending.promise as never);
    expect(text("loading")).toBe("false");

    await act(async () => {
      pending.resolve(ok(tree("/ws/D/a.kif", "/ws/D/b.kif")));
    });
    expect(text("paths")).toContain("/ws/D/b.kif");
    expect(text("error")).toBe("operation:permission_denied");
  });

  it("取り直しが落ちたら一覧の失敗として出す。出ている通知は差し替えない", async () => {
    await mount(tree("/ws/D/a.kif"));
    fetchTree.mockResolvedValueOnce({ success: false, error: { code: "not_found", message: "x" } });
    await act(async () => {
      notifyChange();
    });
    expect(text("error")).toBe("reload:not_found");

    fetchTree.mockResolvedValueOnce({ success: false, error: { code: "io", message: "y" } });
    await act(async () => {
      notifyChange();
    });
    expect(text("error")).toBe("reload:not_found");
  });

  it("行の改名中に届いても、入力欄は同じ行に残る", async () => {
    await mount(tree("/ws/D/a.kif"));
    await act(async () => {
      screen.getByTestId("start-rename-a").click();
    });
    expect(text("renaming")).toBe("/ws/D/a.kif");

    await notify(tree("/ws/D/a.kif", "/ws/D/b.kif"));

    expect(text("renaming")).toBe("/ws/D/a.kif");
  });

  it("中身が同じなら描き直さない（外のエディタで棋譜を保存しても合図は来る）", async () => {
    await mount(tree("/ws/D/a.kif"));
    const before = renders;
    const same = tree("/ws/D/a.kif");
    same.children![0].children![0].lastModified = new Date();
    await notify(same);
    expect(renders).toBe(before);
  });

  it("取得中に何度きっかけが来ても、返ってから1回だけ取り直す", async () => {
    await mount(tree("/ws/D/a.kif"));
    const calls = fetchTree.mock.calls.length;
    const slow = deferred<unknown>();
    await notify(slow.promise as never);
    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/a.kif", "/ws/D/new.kif")));
    await act(async () => {
      notifyChange();
      notifyChange();
    });
    expect(fetchTree.mock.calls.length).toBe(calls + 1);

    await act(async () => {
      slow.resolve(ok(tree("/ws/D/a.kif")));
    });
    expect(fetchTree.mock.calls.length).toBe(calls + 2);
    expect(text("paths")).toContain("/ws/D/new.kif");
  });

  it("開いたままのメニューから、取り直しの後に改名できる", async () => {
    await mount(tree("/ws/D/a.kif"));
    await act(async () => {
      screen.getByTestId("menu-a").click();
    });
    await notify(tree("/ws/D/a.kif", "/ws/D/b.kif"));
    await act(async () => {
      screen.getByTestId("rename-from-menu").click();
    });
    expect(text("renaming")).toBe("/ws/D/a.kif");
  });

  it("ルートの改名の前に始まった取得が後から着いても、選択を落とさない", async () => {
    await mount(tree("/ws/D/a.kif"));
    await act(async () => {
      screen.getByTestId("select-a").click();
    });
    const slow = deferred<unknown>();
    await notify(slow.promise as never);

    renameDir.mockResolvedValueOnce(ok("/ws2"));
    await act(async () => {
      screen.getByTestId("rename-root").click();
    });

    await act(async () => {
      slow.resolve(ok(tree("/ws/D/a.kif", "/ws/D/b.kif")));
    });
    expect(text("paths")).not.toContain("/ws/D/b.kif");
    expect(text("selected")).not.toBe("-");
  });

  async function renameWhileRefreshing() {
    await mount(tree("/ws/D/a.kif"));
    await act(async () => {
      screen.getByTestId("open-a").click();
    });
    const slow = deferred<unknown>();
    await notify(slow.promise as never);
    const rename = deferred<unknown>();
    renameFile.mockReturnValueOnce(rename.promise);
    await act(async () => {
      screen.getByTestId("rename-a").click();
    });
    return { slow, rename };
  }

  it("改名の API が返る前に着いた結果で、開いている棋譜を閉じない", async () => {
    const { slow, rename } = await renameWhileRefreshing();

    await act(async () => {
      slow.resolve(ok(tree("/ws/D/z.kif")));
    });
    expect(text("active")).toBe("/ws/D/a.kif");

    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/z.kif")));
    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/z.kif")));
    await act(async () => {
      rename.resolve(ok("/ws/D/z.kif"));
    });
    expect(text("active")).toBe("/ws/D/z.kif");
  });

  it("改名を終えた後に着いた古い結果で、開いている棋譜を閉じない", async () => {
    const { slow, rename } = await renameWhileRefreshing();

    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/z.kif")));
    await act(async () => {
      rename.resolve(ok("/ws/D/z.kif"));
    });
    expect(text("active")).toBe("/ws/D/z.kif");

    await act(async () => {
      slow.resolve(ok(tree("/ws/D/a.kif")));
    });
    expect(text("active")).toBe("/ws/D/z.kif");
    expect(text("paths")).toContain("/ws/D/z.kif");
  });

  it("操作の途中に届いた合図では取りにいかない", async () => {
    await mount(tree("/ws/D/a.kif"));
    const rename = deferred<unknown>();
    renameFile.mockReturnValueOnce(rename.promise);
    await act(async () => {
      screen.getByTestId("rename-a").click();
    });
    const calls = fetchTree.mock.calls.length;
    await act(async () => {
      notifyChange();
    });
    expect(fetchTree.mock.calls.length).toBe(calls);

    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/z.kif")));
    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/z.kif")));
    await act(async () => {
      rename.resolve(ok("/ws/D/z.kif"));
    });
  });

  it("操作の途中に届いた合図は、操作が失敗して抜けた後に1回取り直す", async () => {
    await mount(tree("/ws/D/a.kif"));
    const rename = deferred<unknown>();
    renameFile.mockReturnValueOnce(rename.promise);
    await act(async () => {
      screen.getByTestId("rename-a").click();
    });
    await act(async () => {
      notifyChange();
    });

    fetchTree.mockResolvedValueOnce(ok(tree("/ws/D/a.kif", "/ws/D/b.kif")));
    await act(async () => {
      rename.resolve({ success: false, error: { code: "permission_denied", message: "x" } });
    });

    expect(text("paths")).toContain("/ws/D/b.kif");
  });
});
