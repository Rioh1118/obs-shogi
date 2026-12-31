// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { indexHealth } from "@/entities/search";
import type { IndexHealth, IndexUiState } from "@/entities/search";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

type Warn = { kind: "place" | "file"; path: string; message: string };

const world = vi.hoisted(() => ({
  appConfig: {
    config: { root_dir: "/ws" },
    isLoading: false,
    chooseRootDir: vi.fn<(opts?: { force?: boolean }) => AsyncResult<string | null, string>>(),
  },
  search: {
    index: null as unknown,
    warns: [] as unknown[],
    clearWarns: vi.fn(),
  },
  watchStatus: "watching" as "watching" | "pending" | "lost",
  copyText: vi.fn(async () => {}),
}));

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () => world.appConfig as unknown as ReturnType<typeof actual.useAppConfig>,
  } satisfies typeof import("@/entities/app-config");
});

vi.mock("@/entities/search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/search")>();
  return {
    ...actual,
    usePositionSearch: () =>
      ({
        state: { index: world.search.index, warns: world.search.warns },
        clearWarns: world.search.clearWarns,
      }) as unknown as ReturnType<typeof actual.usePositionSearch>,
  } satisfies typeof import("@/entities/search");
});

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () =>
      ({ watchStatus: world.watchStatus }) as unknown as ReturnType<typeof actual.useFileTree>,
  } satisfies typeof import("@/entities/file-tree");
});

const { default: WorkspaceTab } = await import("@/features/settings/ui/tabs/WorkspaceTab");

const READY: IndexUiState = {
  state: "Ready",
  dirtyCount: 2,
  scanFailed: false,
  partiallyUnreadable: false,
  indexedFiles: 1200,
  totalFiles: 1300,
  doneFiles: 0,
  currentPath: null,
};

const HEALTH_WORDS: Record<
  IndexHealth,
  { index: Partial<IndexUiState>; label: string; tone: "warn" | "work" | "plain" }
> = {
  ok: { index: {}, label: "準備完了", tone: "plain" },
  notStarted: { index: { state: "Empty" }, label: "未作成", tone: "plain" },
  building: { index: { state: "Building" }, label: "作成中", tone: "work" },
  notRefreshed: { index: { scanFailed: true }, label: "更新できていません", tone: "warn" },
  buildFailed: {
    index: { state: "Empty", scanFailed: true },
    label: "作成できませんでした",
    tone: "warn",
  },
  partiallyUnreadable: {
    index: { partiallyUnreadable: true },
    label: "一部を読めていません",
    tone: "warn",
  },
  partiallyIndexed: {
    index: { indexedFiles: 0 },
    label: "一部を索引に入れられていません",
    tone: "warn",
  },
  notRefreshedAndPartiallyIndexed: {
    index: { scanFailed: true, indexedFiles: 0 },
    label: "更新できず、入れられなかった棋譜もあります",
    tone: "warn",
  },
  partiallyUnreadableAndIndexed: {
    index: { partiallyUnreadable: true, indexedFiles: 0 },
    label: "読めない場所と、入れられなかった棋譜があります",
    tone: "warn",
  },
};

const clipboardWrite = vi.fn<(text: string) => Promise<void>>();
const notify = vi.fn();
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({
      notify,
      dismiss: vi.fn(),
      dismissByKey: vi.fn(),
    })) as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});
const reload = vi.fn();

async function renderTab() {
  const view = render(<WorkspaceTab />);
  await act(async () => {});
  return view;
}

function warn(n: number, kind: Warn["kind"] = "file"): Warn {
  return { kind, path: `/ws/${n}.kif`, message: `読めません${n}` };
}

beforeEach(() => {
  world.appConfig.config = { root_dir: "/ws" };
  world.appConfig.isLoading = false;
  world.appConfig.chooseRootDir.mockReset().mockResolvedValue(Ok(null));
  world.search.index = READY;
  world.search.warns = [];
  world.search.clearWarns.mockReset();
  world.watchStatus = "watching";
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  notify.mockReset();
  reload.mockReset();
  vi.stubGlobal("navigator", { clipboard: { writeText: clipboardWrite } });
  vi.stubGlobal("location", { ...window.location, reload });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "execCommand");
});

describe("「局面検索の索引」の節", () => {
  test.each(Object.entries(HEALTH_WORDS))("具合の語と色を出す: %s", async (health, want) => {
    world.search.index = { ...READY, indexedFiles: READY.totalFiles, ...want.index };
    expect(indexHealth(world.search.index as IndexUiState)).toBe(health);

    const { container } = await renderTab();

    const word = container.querySelector(".wsTab__word");
    expect(word?.textContent).toBe(want.label);
    expect(word?.className).toBe(`wsTab__word wsTab__word--${want.tone}`);
    const marks = word?.querySelectorAll("svg, .wsTab__spin") ?? [];
    expect(marks).toHaveLength(want.tone === "plain" ? 0 : 1);
  });

  test("索引が最新でも、監視が外の変化を拾えていなければ警告の語を出す", async () => {
    world.search.index = { ...READY, indexedFiles: READY.totalFiles };
    world.watchStatus = "lost";

    const { container } = await renderTab();

    const word = container.querySelector(".wsTab__word");
    expect(word?.textContent).toBe("アプリ外の変更を自動で反映できていません");
    expect(word?.className).toBe("wsTab__word wsTab__word--warn");
  });

  test("索引にほかの具合があっても、監視の語を隠さず並べる", async () => {
    world.search.index = { ...READY, indexedFiles: READY.totalFiles, scanFailed: true };
    world.watchStatus = "lost";

    const { container } = await renderTab();

    const words = [...container.querySelectorAll(".wsTab__word")].map((w) => w.textContent);
    expect(words).toEqual(["更新できていません", "アプリ外の変更を自動で反映できていません"]);
  });

  test("監視を作っている最中は、拾えていないと言わない", async () => {
    world.search.index = { ...READY, indexedFiles: READY.totalFiles };
    world.watchStatus = "pending";

    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__word")?.textContent).toBe("準備完了");
  });

  test.each<[IndexUiState["state"], string]>([
    ["Restoring", "復元中"],
    ["Building", "作成中"],
    ["Updating", "更新中"],
  ])("作業中の語は状態で分かれる: %s", async (state, label) => {
    world.search.index = { ...READY, state };

    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__word")?.textContent).toBe(label);
  });

  test("検索できる棋譜と、反映を待っている棋譜の件数を、桁で区切って示す", async () => {
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__summary")?.textContent).toBe(
      "1,300件の棋譜のうち、1,200件を検索できます。2件の棋譜が、反映を待っています。",
    );
  });

  test("全部を検索できて、反映を待っている棋譜がない場合", async () => {
    world.search.index = { ...READY, indexedFiles: READY.totalFiles, dirtyCount: 0 };
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__summary")?.textContent).toBe(
      "1,300件の棋譜の全部を検索できます。反映を待っている棋譜はありません。",
    );
  });

  test("走査に失敗した場合は、反映を待っている棋譜がないと示さない", async () => {
    world.search.index = { ...READY, dirtyCount: 0, scanFailed: true };
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__summary")?.textContent).toContain(
      "反映を待っている棋譜の件数は、確認できていません。",
    );
  });

  test("進捗バーは作業中で分母があるときだけ出す", async () => {
    const { container, rerender } = await renderTab();
    expect(container.querySelector(".wsTab__progress")).toBeNull();

    world.search.index = { ...READY, state: "Building", totalFiles: 0 };
    rerender(<WorkspaceTab />);
    expect(container.querySelector(".wsTab__progress")).toBeNull();

    world.search.index = {
      ...READY,
      state: "Building",
      totalFiles: 200,
      doneFiles: 50,
      currentPath: "/ws/a.kif",
    };
    rerender(<WorkspaceTab />);

    expect(container.querySelector(".wsTab__progressLeft")?.textContent).toBe("50 / 200件25%");
    expect(container.querySelector(".wsTab__progressPath")?.textContent).toBe("/ws/a.kif");
    expect(container.querySelector<HTMLElement>(".wsTab__barFill")?.style.width).toBe("25%");
  });

  test("未作成なら分母があっても進捗バーを出さない", async () => {
    world.search.index = { ...READY, state: "Empty", totalFiles: 10 };
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__progress")).toBeNull();
  });

  test("更新中の分母は未同期の数で、対象ファイルの数ではない", async () => {
    world.search.index = { ...READY, state: "Updating", dirtyCount: 4, doneFiles: 1 };
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__progressLeft")?.textContent).toBe("1 / 4件25%");
    expect(container.querySelector(".wsTab__progressPath")).toBeNull();
  });

  test("進捗は 0 から 100 に収める", async () => {
    world.search.index = { ...READY, state: "Building", totalFiles: 10, doneFiles: 30 };
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__pct")?.textContent).toBe("100%");
  });

  test("警告が無ければ一覧もクリアのボタンも出さない", async () => {
    const { container } = await renderTab();

    expect(container.querySelector(".wsTab__warns")).toBeNull();
    expect(screen.queryByRole("button", { name: "警告をクリア" })).toBeNull();
  });

  test("警告は5件まで、場所を先に出し、切った数を言う", async () => {
    world.search.warns = [1, 2, 3, 4, 5, 6].map((n) => warn(n)).concat(warn(7, "place"));
    const { container } = await renderTab();

    const paths = [...container.querySelectorAll(".wsTab__warnPath")].map((p) => p.textContent);
    expect(paths).toHaveLength(5);
    expect(paths[0]).toBe("/ws/7.kif");
    expect(
      screen.getByText("ほか 2 件（読めなかった場所を先に、5 件だけ表示しています）"),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "読み取り警告 7件" })).toBeTruthy();
  });

  test("全部出せたら切った数を言わない", async () => {
    world.search.warns = [warn(1)];
    await renderTab();

    expect(screen.queryByText(/件だけ表示しています/)).toBeNull();
    expect(screen.getByRole("cell", { name: "読めません1" })).toBeTruthy();
  });

  test("「警告をクリア」は警告を消す", async () => {
    world.search.warns = [warn(1)];
    await renderTab();

    fireEvent.click(screen.getByRole("button", { name: "警告をクリア" }));

    expect(world.search.clearWarns).toHaveBeenCalledTimes(1);
  });
});

describe("「棋譜のフォルダ」の節", () => {
  const change = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "別のフォルダに変更…" });

  test("コピーは保存場所のパスを書く", async () => {
    await renderTab();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "コピー" }));
    });

    expect(clipboardWrite).toHaveBeenCalledWith("/ws");
  });

  test("クリップボードの API が拒んだら、選択を写す経路へ落ちる", async () => {
    clipboardWrite.mockRejectedValue(new Error("denied"));
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand as unknown as typeof document.execCommand;
    await renderTab();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "コピー" }));
    });

    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  test("どの経路でも写せなければ、通知に出す", async () => {
    clipboardWrite.mockRejectedValue(new Error("denied"));
    document.execCommand = (() => false) as unknown as typeof document.execCommand;
    await renderTab();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "コピー" }));
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "パスをコピーできませんでした" }),
    );
  });

  test("読み込み中はコピーできない", async () => {
    world.appConfig.isLoading = true;
    await renderTab();

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "コピー" }).disabled).toBe(true);
  });

  test("設定を書いている間は変更を押せない", async () => {
    world.appConfig.isLoading = true;
    await renderTab();

    expect(change().disabled).toBe(true);
  });

  test("選んだらアプリを読み直す", async () => {
    world.appConfig.chooseRootDir.mockResolvedValue(Ok("/next"));
    await renderTab();

    await act(async () => {
      fireEvent.click(change());
    });

    expect(world.appConfig.chooseRootDir).toHaveBeenCalledWith({ force: true });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("選ばなければ読み直さない", async () => {
    await renderTab();

    await act(async () => {
      fireEvent.click(change());
    });

    expect(world.appConfig.chooseRootDir).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText("ワークスペースを変更できませんでした")).toBeNull();
  });

  test("変更に失敗したら、読み直さないで理由を出す。次に取り消したら消す", async () => {
    world.appConfig.chooseRootDir.mockResolvedValueOnce(Err("書けない"));
    await renderTab();

    await act(async () => {
      fireEvent.click(change());
    });

    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("ワークスペースを変更できませんでした")).toBeTruthy();
    expect(screen.getByText(/書けない/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(change());
    });

    expect(screen.queryByText("ワークスペースを変更できませんでした")).toBeNull();
  });
});
