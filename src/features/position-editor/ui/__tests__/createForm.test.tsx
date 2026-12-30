// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { describe, expect, test, afterEach, beforeEach, onTestFinished, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { FileTreeNode, FsError } from "@/entities/file-tree";

const createNewFile = vi.fn();

function chooseDir(label: string) {
  fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-dir")!);
  const row = screen
    .getAllByRole("option")
    .find((option) => option.firstElementChild?.textContent === label);
  if (!row) throw new Error(`行が無い: ${label}`);
  fireEvent.click(row);
}

const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({
    name,
    path,
    isDirectory: true,
    children,
  }) as FileTreeNode;

const TREE = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
let tree: FileTreeNode | null = TREE;

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile, fileTree: tree }),
}));

const appConfig = vi.hoisted(() => ({
  config: null as import("@/entities/app-config").AppConfig | null,
  setSaveDirConfig: vi.fn(async () => ({ success: true as const, data: undefined })),
}));
vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => appConfig) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

const { EditorInModal } = await import("@/features/position-editor/ui/__tests__/editorInModal");

const CONFLICT: FsError = {
  code: "already_exists",
  message: "destination already exists",
  path: "/root/a.kif",
};
const DENIED: FsError = {
  code: "permission_denied",
  message: "permission denied",
  path: "/root",
};

beforeEach(() => {
  tree = TREE;
  createNewFile.mockReset();
  createNewFile.mockResolvedValue({ success: true });
});
afterEach(cleanup);

const square = (x: number, y: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `.pos-editor__square[data-x="${x}"][data-y="${y}"]`,
  );
  if (!el) throw new Error(`升が無い: (${x}, ${y})`);
  return el;
};

const nameInput = () => screen.getByLabelText("ファイル名");
const createButton = () => screen.getByRole("button", { name: "作成して開く" });

const submit = async (name = "45角戦法") => {
  fireEvent.change(nameInput(), { target: { value: name } });
  await act(async () => {
    fireEvent.click(createButton());
  });
};

describe("出口に書く初期局面", () => {
  test("手合割のままなら手合割として書く", async () => {
    render(<EditorInModal />);
    await submit();

    expect(createNewFile).toHaveBeenCalledTimes(1);
    expect(createNewFile.mock.calls[0]![1].initialPosition).toEqual({ preset: "HIRATE" });
  });

  test("並べ替えたら盤ごと書く", async () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(square(7, 6));
    await submit();

    const initial = createNewFile.mock.calls[0]![1].initialPosition;
    expect(initial.preset).toBe("OTHER");
    expect(initial.data.board[6][6]).toEqual({});
  });

  test("手番だけ変えても盤ごと書く", async () => {
    render(<EditorInModal />);
    fireEvent.click(screen.getByRole("radio", { name: "後手番" }));
    await submit();

    const initial = createNewFile.mock.calls[0]![1].initialPosition;
    expect(initial.preset).toBe("OTHER");
    expect(initial.data.color).toBe(Color.White);
  });

  test("別の手合割を選び直したら、その手合割として書く", async () => {
    render(<EditorInModal />);
    fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-handicap")!);
    fireEvent.click(screen.getByRole("option", { name: "二枚落ち" }));
    await submit();

    expect(createNewFile.mock.calls[0]![1].initialPosition).toEqual({ preset: "2" });
  });
});

describe("ファイルの欄", () => {
  test("名前が空なら押せない", () => {
    render(<EditorInModal />);
    expect(createButton()).toHaveProperty("disabled", true);
  });

  test("拡張子は形式が決める", async () => {
    render(<EditorInModal />);
    fireEvent.click(screen.getByRole("radio", { name: "csa" }));
    await submit();

    expect(createNewFile.mock.calls[0]![1].fileName).toBe("45角戦法.csa");
  });

  test("保存先を選べる", async () => {
    render(<EditorInModal />);
    chooseDir("/角換わり");
    await submit();

    expect(createNewFile.mock.calls[0]![0]).toBe("/root/角換わり");
  });

  test("選んでいたフォルダが消えたら、値を残して断り、作成しない", async () => {
    render(<EditorInModal />);
    chooseDir("/角換わり");

    tree = dir("root", "/root");
    await submit();

    expect(screen.getByLabelText<HTMLInputElement>("保存先").value).toBe("/角換わり");
    expect(
      screen.getByText("このフォルダはありません。ほかのフォルダを選択してください"),
    ).toBeTruthy();
    expect(createNewFile).not.toHaveBeenCalled();
  });

  test("メモは開始局面のコメントとして渡る（AC-M23）", async () => {
    render(<EditorInModal />);
    fireEvent.change(screen.getByLabelText("メモ（任意）"), {
      target: { value: "先手良し\n要検討" },
    });
    await submit();

    expect(createNewFile.mock.calls[0]![1].comment).toBe("先手良し\n要検討");
  });

  test.each([
    ["先手（任意）", "後手（任意）"],
    ["後手（任意）", "先手（任意）"],
  ])("%s、%s の順に入力しても、両方とも渡す", async (...order) => {
    const names: Record<string, string> = {
      "先手（任意）": "先手の人",
      "後手（任意）": "後手の人",
    };
    render(<EditorInModal />);
    for (const label of order) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: names[label] } });
    }
    await submit();

    expect(createNewFile.mock.calls[0]![1].gameInfo).toEqual({
      black: "先手の人",
      white: "後手の人",
    });
  });

  test("作成した場所を、棋譜を作成する場合の保存先として保存する", async () => {
    appConfig.config = { root_dir: "/root", engine_root: null };
    onTestFinished(() => {
      appConfig.config = null;
    });
    render(<EditorInModal />);
    chooseDir("/角換わり");
    await submit();

    expect(appConfig.setSaveDirConfig).toHaveBeenCalledWith({
      save_dir_create_file: "角換わり",
      save_dir_recent: ["角換わり"],
    });
  });

  test("タグの欄は無い（AC-M24）", () => {
    render(<EditorInModal />);

    expect(screen.queryByLabelText("タグ")).toBeNull();
  });
});

describe("断りが出ていても", () => {
  test("「作成して開く」は押せるまま", async () => {
    render(<EditorInModal />);
    fireEvent.change(nameInput(), { target: { value: "45角戦法" } });
    fireEvent.click(square(8, 7));
    fireEvent.click(square(7, 6));

    expect(document.querySelector(".notice--danger")).not.toBeNull();
    expect(createButton()).toHaveProperty("disabled", false);

    await submit();
    expect(createNewFile).toHaveBeenCalledTimes(1);
  });
});

describe("失敗の見せ方", () => {
  test("同じ名前の棋譜がある場合は、名前の入力欄の下に示す", async () => {
    createNewFile.mockResolvedValue({ success: false, error: CONFLICT });
    render(<EditorInModal />);
    await submit();

    expect(nameInput().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("同じ名前の棋譜があります。別の名前を入力してください。")).toBeTruthy();
    expect(document.querySelector(".fsError")).toBeNull();
  });

  test("それ以外はフォームの中に出す", async () => {
    createNewFile.mockResolvedValue({ success: false, error: DENIED });
    render(<EditorInModal />);
    await submit();

    expect(document.querySelector(".fsError")?.textContent).toContain("棋譜を作成できませんでした");
    expect(nameInput().getAttribute("aria-invalid")).toBeNull();
  });

  test("失敗しても入力欄が残る", async () => {
    createNewFile.mockResolvedValue({ success: false, error: DENIED });
    render(<EditorInModal />);
    await submit();

    expect(nameInput()).toHaveProperty("value", "45角戦法");
  });

  test("失敗しても盤が残る", async () => {
    createNewFile.mockResolvedValue({ success: false, error: DENIED });
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(square(7, 6));
    await submit();

    expect(square(7, 6).querySelector(".piece")).not.toBeNull();
  });

  test("二度押しても2本作らない", async () => {
    let settle: (v: unknown) => void = () => undefined;
    createNewFile.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    render(<EditorInModal />);

    fireEvent.change(nameInput(), { target: { value: "45角戦法" } });
    const button = createButton();
    fireEvent.click(button);
    fireEvent.click(button);

    await act(async () => {
      settle({ success: true });
    });
    expect(createNewFile).toHaveBeenCalledTimes(1);
  });
});

test("保存先が無ければ、名前を打っても作成を押せない", () => {
  tree = null;
  render(<EditorInModal />);
  fireEvent.change(nameInput(), { target: { value: "45角戦法" } });

  expect(screen.getByText("保存先がありません。先にワークスペースを開いてください")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成して開く" }).disabled).toBe(
    true,
  );
});

describe("作成中", () => {
  const pressCreatePending = () => {
    let settle: (v: unknown) => void = () => undefined;
    createNewFile.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    fireEvent.change(nameInput(), { target: { value: "45角戦法" } });
    fireEvent.click(createButton());
    return async (result: unknown) => {
      await act(async () => {
        settle(result);
      });
    };
  };

  const boardFace = () => document.querySelector<HTMLElement>(".pos-editor__main:not([hidden])")!;

  test("盤のパネルを止め、ボタンが作成中を名乗る", async () => {
    render(<EditorInModal />);
    const finish = pressCreatePending();

    expect(boardFace().hasAttribute("inert")).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成しています" }).disabled).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "キャンセル" }).disabled).toBe(
      true,
    );

    await finish({ success: true });
  });

  test("失敗したら止めるのを解き、閉じられるように戻る", async () => {
    const onClose = vi.fn();
    render(<EditorInModal onClose={onClose} />);
    const finish = pressCreatePending();

    await finish({ success: false, error: DENIED });

    expect(boardFace().hasAttribute("inert")).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成して開く" }).disabled).toBe(
      false,
    );

    fireEvent.click(document.querySelector<HTMLElement>(".modal__overlay")!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("失敗の後は Esc の優先順へ戻る", async () => {
    render(<EditorInModal />);
    const finish = pressCreatePending();
    await finish({ success: false, error: DENIED });

    fireEvent.click(square(7, 7));
    fireEvent.keyDown(square(5, 5), { key: "Escape" });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(false);
  });
});
