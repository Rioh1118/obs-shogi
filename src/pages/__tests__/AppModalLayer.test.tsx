// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";

import type { FileConflictState } from "@/entities/file-tree";

const closeModal = vi.fn();
const resolveConflictByRename = vi.fn();
const closeConflict = vi.fn(() => {
  stub.conflict = null;
});
const clearKifuError = vi.fn(() => {
  stub.kifuError = null;
});
const stub = {
  conflict: null as FileConflictState | null,
  kifuError: null as { code: string; message: string } | null,
};

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({
    conflict: stub.conflict,
    kifuError: stub.kifuError,
    closeConflict,
    resolveConflictByRename,
    clearKifuError,
  }),
}));

vi.mock("@/shared/lib/router/useURLParams", () => ({
  useURLParams: () => ({ closeModal, openModal: vi.fn(), updateParams: vi.fn(), params: {} }),
}));

const noModal = { default: () => null };
for (const path of [
  "@/features/create-file/ui/CreateFileModal",
  "@/pages/StudyPositionsPage",
  "@/features/edit-kifu-header/ui/KifuHeaderModal",
  "@/widgets/play-view/ui/GameOverModal",
]) {
  vi.doMock(path, () => noModal);
}

const throwing = { settings: false };
const settingsRenders = vi.fn();
vi.doMock("@/features/settings/ui/SettingsModal", () => ({
  default: () => {
    settingsRenders();
    if (throwing.settings) throw new Error("設定モーダルの中で落ちた");
    return null;
  },
}));
vi.mock("@/features/kifu-read-error", () => ({ KifuReadErrorDialog: () => null }));
vi.mock("@/shared/ui/Modal", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const { default: AppModalLayer } = await import("@/pages/AppModalLayer");

const RENAME_CONFLICT: FileConflictState = {
  request: { kind: "rename_file", path: "/root/a.kif", newName: "b.kif" },
  error: { code: "already_exists", message: "destination already exists" },
};

beforeEach(() => {
  stub.conflict = null;
  stub.kifuError = null;
  throwing.settings = false;
  closeConflict.mockClear();
  clearKifuError.mockClear();
  closeModal.mockReset();
  resolveConflictByRename.mockReset().mockResolvedValue({ success: true, data: undefined });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function resolveWith(name: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: name } });
  await act(async () => {
    fireEvent.submit(document.querySelector("form")!);
  });
}

test("衝突が起きても、URL で開くモーダルの全部を描き直さない", () => {
  const layer = () => (
    <MemoryRouter>
      <AppModalLayer />
    </MemoryRouter>
  );
  const view = render(layer());
  settingsRenders.mockClear();

  stub.conflict = RENAME_CONFLICT;
  view.rerender(layer());

  expect(screen.getByRole("textbox")).toBeTruthy();
  expect(settingsRenders).not.toHaveBeenCalled();
});

describe("衝突の解決", () => {
  test("入力した名前で実行し直して、URL のモーダルは閉じない", async () => {
    stub.conflict = RENAME_CONFLICT;
    render(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );

    await resolveWith("c.kif");

    expect(resolveConflictByRename).toHaveBeenCalledWith("c.kif");
    expect(closeModal).not.toHaveBeenCalled();
  });
});

describe("モーダル層の境界", () => {
  test("落ちても箱を作らない", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.settings = true;

    const { container } = render(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );

    expect(
      container.querySelector(".error-fallback"),
      "in-flow の箱を出すと `.app-layout` の1行目を取り、本体が3行目へ押し出される",
    ).toBeNull();
    expect(screen.getByText("モーダルを表示できませんでした。")).toBeTruthy();
  });

  test("行き先が変わったら、境界もリセットする", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.settings = true;

    function GoElsewhere() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate("/other")}>
          移動
        </button>
      );
    }

    render(
      <MemoryRouter>
        <GoElsewhere />
        <AppModalLayer />
      </MemoryRouter>,
    );
    expect(screen.getByText("モーダルを表示できませんでした。")).toBeTruthy();

    throwing.settings = false;
    fireEvent.click(screen.getByText("移動"));

    expect(screen.queryByText("モーダルを表示できませんでした。")).toBeNull();
  });

  test("待っている操作が原因なら、それを取り消す出口を出して結果を知らせる", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.settings = true;
    stub.conflict = RENAME_CONFLICT;

    render(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("待っている操作を取り消す"));

    expect(closeConflict).toHaveBeenCalled();
    expect(screen.getByText(/待っていた操作を取り消しました/)).toBeTruthy();
  });

  test("知らせるだけの失敗なら、綴りも軽い", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.settings = true;
    stub.kifuError = { code: "unreadable", message: "読めない" };

    render(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );

    expect(screen.getByText("知らせを閉じる")).toBeTruthy();
  });

  test("`kifuError` が消えたら、境界もリセットする", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.settings = true;
    stub.kifuError = { code: "unreadable", message: "読めない" };

    const { rerender } = render(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );
    expect(screen.getByText("モーダルを表示できませんでした。")).toBeTruthy();

    throwing.settings = false;
    stub.kifuError = null;
    rerender(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );

    expect(screen.queryByText("モーダルを表示できませんでした。")).toBeNull();
  });

  test("URL を持たない衝突が消えたら、境界もリセットする", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.settings = true;
    stub.conflict = RENAME_CONFLICT;

    const { rerender } = render(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );
    expect(screen.getByText("モーダルを表示できませんでした。")).toBeTruthy();

    throwing.settings = false;
    stub.conflict = null;
    rerender(
      <MemoryRouter>
        <AppModalLayer />
      </MemoryRouter>,
    );

    expect(screen.queryByText("モーダルを表示できませんでした。")).toBeNull();
  });
});
