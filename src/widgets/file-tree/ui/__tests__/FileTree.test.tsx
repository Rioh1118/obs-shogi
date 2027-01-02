// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";

import type { FileTreeFailure, FsError } from "@/entities/file-tree";

const stub = {
  fileTree: null as { path: string; name: string } | null,
  isLoading: false,
  error: null as FileTreeFailure | null,
};

const asOperationFailure = (error: FsError | null): FileTreeFailure | null =>
  error && { from: "operation", error };

const clearError = vi.fn();

let nextError: FsError | null = null;
let repaint: (() => void) | null = null;
let release: (() => void) | null = null;

const refreshTree = vi.fn(async () => {
  stub.isLoading = true;
  stub.error = null;
  repaint?.();

  await new Promise<void>((resolve) => {
    release = resolve;
  });

  stub.isLoading = false;
  stub.error = nextError && { from: "reload", error: nextError };
  repaint?.();

  return nextError ? ({ success: false, error: nextError } as const) : ({ success: true } as const);
});

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({
    fileTree: stub.fileTree,
    isLoading: stub.isLoading,
    error: stub.error,
    menu: null,
    deleteNode: vi.fn(),
    moveNode: vi.fn(),
    closeContextMenu: vi.fn(),
    startInlineRename: vi.fn(),
    clearError,
    refreshTree,
  }),
}));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: { root_dir: "/root" } }),
}));

const openModal = vi.fn();
vi.mock("@/shared/lib/router/useURLParams", () => ({
  useURLParams: () => ({ openModal, closeModal: vi.fn(), updateParams: vi.fn(), params: {} }),
}));

vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({
      notify: vi.fn(),
      dismiss: vi.fn(),
    })) as unknown as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

vi.mock("@/entities/game/model/useGame", async () => {
  const actual = await vi.importActual<typeof import("@/entities/game/model/useGame")>(
    "@/entities/game/model/useGame",
  );
  const mocked = { ...actual, useLoadedKifuPath: () => null };
  return mocked satisfies typeof import("@/entities/game/model/useGame");
});

vi.mock("@/widgets/file-tree/ui/RootNode", () => ({
  default: ({ node }: { node: { name: string } }) => <div data-testid="tree">{node.name}</div>,
}));

const { default: FileTree } = await import("@/widgets/file-tree/ui/FileTree");

const TREE = { path: "/root", name: "root" };
const IO_ERROR: FsError = { code: "io", message: "os error 5", path: "/root/a.kif" };
const DENIED: FsError = { code: "permission_denied", message: "denied", path: "/root/a.kif" };
const ROOT_GONE: FsError = { code: "not_found", message: "root is missing", path: "/root" };

const CONFIG_FAILED: FsError = {
  code: "config_write_failed",
  message: "ワークスペースの更新に失敗しました: disk full",
  path: "/root2",
};
const BAD_NAME: FsError = {
  code: "invalid_name_separator",
  message: "name contains a path separator",
  path: "/root",
};

beforeEach(() => {
  stub.fileTree = null;
  stub.isLoading = false;
  stub.error = null;
  nextError = null;
  repaint = null;
  release = null;
  clearError.mockClear();
  refreshTree.mockClear();
  openModal.mockClear();
});

afterEach(cleanup);

function mount() {
  const view = render(<FileTree />);
  repaint = () => view.rerender(<FileTree />);
  return view;
}

function noticeBody() {
  return Array.from(screen.getByRole("alert").querySelectorAll(".fsError__lead"))
    .map((el) => el.textContent ?? "")
    .join("\n");
}

async function startRetry() {
  await act(async () => {
    screen.getByRole("button", { name: "もう一度読み込む" }).click();
  });
}

async function finishRetry() {
  await act(async () => {
    release?.();
    await Promise.resolve();
  });
}

describe("FileTree の失敗表示", () => {
  test("ファイル操作が失敗しても、ツリーは残る", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    render(<FileTree />);

    expect(screen.getByTestId("tree")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("読み書きできませんでした");
  });

  test("失敗した対象のパスが出る", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    render(<FileTree />);

    expect(screen.getByRole("alert").textContent).toContain("/root/a.kif");
  });

  test("Rust の生メッセージは折りたたんだ中に置き、そのまま本文にしない", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    render(<FileTree />);

    const detail = screen.getByText("技術的な詳細").closest("details");
    expect(detail).toBeTruthy();
    expect(detail!.hasAttribute("open")).toBe(false);
    expect(detail!.textContent).toContain("os error 5");
    expect(noticeBody()).not.toContain("os error 5");
  });

  test("ツリーがまだ無いときは、その場に失敗を出す", () => {
    stub.fileTree = null;
    stub.error = asOperationFailure({ code: "permission_denied", message: "denied" });

    render(<FileTree />);

    expect(screen.queryByTestId("tree")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("権限がありません");
    expect(screen.queryByText(/ルートディレクトリを選択/)).toBeNull();
  });

  test("再読み込みを押すと読み直す", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();
    await startRetry();

    expect(refreshTree).toHaveBeenCalledTimes(1);
  });

  test("失敗を出したら、その中へフォーカスが移る", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog!.contains(document.activeElement)).toBe(true);
  });

  test("ツリーが残っているときは閉じられる", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    render(<FileTree />);

    await act(async () => {
      screen.getByRole("button", { name: "閉じる" }).click();
    });

    expect(clearError).toHaveBeenCalledTimes(1);
  });

  test("ツリーが無いときは閉じるを出さない。閉じても何も出せない", () => {
    stub.fileTree = null;
    stub.error = asOperationFailure(IO_ERROR);

    render(<FileTree />);

    expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeTruthy();
  });

  test("失敗が無ければ何も出さない", () => {
    stub.fileTree = TREE;
    stub.error = null;

    render(<FileTree />);

    expect(screen.getByTestId("tree")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("tier による出し分け", () => {
  test("入力が原因の失敗では、何を直せばよいかが本文に出る", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(BAD_NAME);

    mount();

    expect(noticeBody()).toContain("/");
  });

  test("入力が原因の失敗では、再読み込みを出さない", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(BAD_NAME);

    mount();

    expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
  });

  test("一時的かもしれない失敗では、再読み込みを出す", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();

    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeTruthy();
  });

  test("ツリーが読めないまま直らない失敗なら、ワークスペースを選び直せる", async () => {
    stub.fileTree = null;
    stub.error = asOperationFailure(DENIED);

    mount();

    expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
    await act(async () => {
      screen.getByRole("button", { name: "ワークスペースを選択し直す" }).click();
    });

    expect(openModal).toHaveBeenCalledWith("settings", { tab: "workspace" });
  });

  test("ルートが消えたときも、ワークスペースを選び直せる", async () => {
    stub.fileTree = null;
    stub.error = asOperationFailure(ROOT_GONE);

    mount();

    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeTruthy();
    await act(async () => {
      screen.getByRole("button", { name: "ワークスペースを選択し直す" }).click();
    });

    expect(openModal).toHaveBeenCalledWith("settings", { tab: "workspace" });
  });

  test("ツリーが残っていても、直らない失敗ならワークスペースを選び直せる", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(DENIED);

    mount();

    expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
    await act(async () => {
      screen.getByRole("button", { name: "ワークスペースを選択し直す" }).click();
    });

    expect(openModal).toHaveBeenCalledWith("settings", { tab: "workspace" });
  });

  test("設定だけ書けなかったときは、操作が失敗したと書かない", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(CONFIG_FAILED);

    mount();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("設定に保存できませんでした");
  });

  test("開発者向けのログは本文に出さない", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(BAD_NAME);

    mount();

    expect(noticeBody()).not.toContain("path separator");
    expect(screen.getByText("技術的な詳細").closest("details")!.textContent).toContain(
      "path separator",
    );
  });

  test("tier は見た目にも出る", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(DENIED);

    mount();

    expect(screen.getByRole("alert").closest(".fsError")!.className).toContain("fsError--danger");
  });
});

describe("再読み込みの最中", () => {
  test("操作の失敗から再読み込みして失敗しても、完了したとは言わない", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);
    nextError = IO_ERROR;
    mount();

    await act(async () => {
      screen.getByRole("button", { name: "もう一度読み込む" }).click();
    });
    await act(async () => {
      release?.();
      await Promise.resolve();
    });

    expect(screen.queryByText(/操作は完了しましたが/)).toBeNull();
  });

  test("読み直しが通った後の操作で一覧だけが落ちたら、完了したと言う", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);
    nextError = null;
    const view = mount();

    await startRetry();
    await finishRetry();
    stub.error = { from: "reload", error: IO_ERROR };
    view.rerender(<FileTree />);

    expect(screen.getByText(/操作は完了しましたが/)).toBeTruthy();
  });

  test("読み込み中でもツリーは消えない", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();
    await startRetry();

    expect(screen.getByTestId("tree")).toBeTruthy();
  });

  test("読み込み中も、何が失敗したかは出したままにする", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();
    await startRetry();

    expect(screen.getByRole("alert").textContent).toContain("読み書きできませんでした");
  });

  test("読み込み中はボタンがそう表示し、押せない", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();
    await startRetry();

    const btn = screen.getByRole("button", { name: "読み込み中…" });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  test("読み込みが成功したら失敗表示は消える", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);
    nextError = null;

    mount();
    await startRetry();
    await finishRetry();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("tree")).toBeTruthy();
  });

  test("読み込みが失敗し続けても、もう一度押せる", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);
    nextError = IO_ERROR;

    mount();
    await startRetry();
    await finishRetry();

    const btn = screen.getByRole("button", { name: "もう一度読み込む" });
    expect((btn as HTMLButtonElement).disabled).toBe(false);

    await startRetry();
    expect(refreshTree).toHaveBeenCalledTimes(2);
  });

  test("読み直しても直らない失敗では、再読み込みを出さない", () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(DENIED);

    mount();

    expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
  });

  test("ツリーがまだ無いときは、読み込み中に Spinner を出す", async () => {
    stub.fileTree = null;
    stub.error = asOperationFailure(IO_ERROR);

    mount();
    await startRetry();

    expect(screen.queryByTestId("tree")).toBeNull();
    expect(screen.getAllByRole("status").map((el) => el.textContent)).toContain("読み込み中…");
  });

  test("読み直しの最中でも Escape で閉じられる", async () => {
    stub.fileTree = TREE;
    stub.error = asOperationFailure(IO_ERROR);

    mount();
    await startRetry();

    expect(screen.getByRole("alert")).toBeTruthy();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(clearError).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
