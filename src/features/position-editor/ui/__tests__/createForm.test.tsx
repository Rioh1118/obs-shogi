// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { describe, expect, test, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { FileTreeNode, FsError } from "@/entities/file-tree";

/**
 * 組んだ局面から棋譜を作る（状態遷移表の X11 / X12a〜c）。
 *
 * **見どころは出口に何を書くか。** 手合割のままなら手合割として、
 * 並べ替えたなら盤ごと書く。取り違えると、並べ替えが黙って落ちるか、
 * 平手の棋譜から手合割が消える。
 */

const createNewFile = vi.fn();

/** 保存先の欄（打てる欄と一覧）を開き、場所が `label` の行を押す */
function chooseDir(label: string) {
  fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-dir")!);
  const row = screen
    .getAllByRole("option")
    .find((option) => option.firstElementChild?.textContent === label);
  if (!row) throw new Error(`行が無い: ${label}`);
  fireEvent.click(row);
}

/** 保存先の一覧に要る欄だけを持つツリー */
const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({
    name,
    path,
    isDirectory: true,
    children,
  }) as FileTreeNode;

const TREE = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
/** ツリーの読み直しを試すときだけ差し替える */
let tree: FileTreeNode | null = TREE;

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile, fileTree: tree }),
}));

/** 保存先の欄は前回作った場所と最近使った場所を設定から読み、作成に成功したら書く */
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
const createButton = () => screen.getByRole("button", { name: "作成" });

const submit = async (name = "45角戦法") => {
  fireEvent.change(nameInput(), { target: { value: name } });
  await act(async () => {
    fireEvent.click(createButton());
  });
};

describe("出口に書く初期局面", () => {
  test("手合割のままなら手合割として書く", async () => {
    // 常に `OTHER` にすると、平手をそのまま作っただけの棋譜から手合割が消える
    render(<EditorInModal />);
    await submit();

    expect(createNewFile).toHaveBeenCalledTimes(1);
    expect(createNewFile.mock.calls[0]![1].initialPosition).toEqual({ preset: "HIRATE" });
  });

  test("並べ替えたら盤ごと書く", async () => {
    // 常に手合割として書くと、並べ替えが黙って落ちる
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
    fireEvent.click(screen.getByRole("button", { name: "変更" }));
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
    fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-format")!);
    fireEvent.click(screen.getByRole("option", { name: "csa" }));
    await submit();

    expect(createNewFile.mock.calls[0]![1].fileName).toBe("45角戦法.csa");
  });

  test("保存先を選べる", async () => {
    // ようこそ画面から開くと `dir=` が来ない。欄が無いと黙って root へ作る
    render(<EditorInModal />);
    chooseDir("/角換わり");
    await submit();

    expect(createNewFile.mock.calls[0]![0]).toBe("/root/角換わり");
  });

  test("選んでいたフォルダが消えたら、値を残して断り、作成しない", async () => {
    // 黙ってルートへ戻すと、選んだ場所と違う所へ書く（仕様 `save-folder.md` の「断り」）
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
    fireEvent.change(screen.getByLabelText("メモ"), { target: { value: "先手良し\n要検討" } });
    await submit();

    expect(createNewFile.mock.calls[0]![1].comment).toBe("先手良し\n要検討");
  });

  test("タグの欄は無い（AC-M24）", () => {
    render(<EditorInModal />);

    expect(screen.queryByLabelText("タグ")).toBeNull();
  });
});

describe("断りが出ていても", () => {
  test("「作成」は押せるまま", async () => {
    // 押せなくすると詰将棋が作れない
    render(<EditorInModal />);
    fireEvent.change(nameInput(), { target: { value: "45角戦法" } });
    fireEvent.click(square(8, 7));
    fireEvent.click(square(7, 6)); // 7筋に先手の歩が2枚になる

    expect(document.querySelector(".notice--danger")).not.toBeNull();
    expect(createButton()).toHaveProperty("disabled", false);

    await submit();
    expect(createNewFile).toHaveBeenCalledTimes(1);
  });
});

describe("失敗の見せ方", () => {
  test("衝突はこのフォームに出さない", async () => {
    // 別名を選ぶ対話が引き取る。ここで描くと対話の背後に二重に出る
    createNewFile.mockResolvedValue({ success: false, error: CONFLICT });
    render(<EditorInModal />);
    await submit();

    expect(document.querySelector(".fsError")).toBeNull();
  });

  test("それ以外はフォームの中に出す", async () => {
    createNewFile.mockResolvedValue({ success: false, error: DENIED });
    render(<EditorInModal />);
    await submit();

    expect(document.querySelector(".fsError")).not.toBeNull();
  });

  test("失敗しても入力欄が残る", async () => {
    // 差し替えると入力欄が消え、キーボードの利用者は自分がどこにいるか分からなくなる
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
    // 1度目の後は「作成中...」に変わるので、要素を先に掴んでおく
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
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成" }).disabled).toBe(true);
});

describe("作成中", () => {
  /** 書き込みを保留にして「作成」を押す。返す関数で結果を返す */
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

  test("盤のパネルを沈めて止め、ボタンが作成中を名乗る", async () => {
    // 受け付けないだけだと「押しても何も起きない」になる。止まっていることを見せる
    render(<EditorInModal />);
    const finish = pressCreatePending();

    expect(boardFace().classList.contains("is-busy")).toBe(true);
    expect(boardFace().hasAttribute("inert")).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成中…" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "キャンセル" }).disabled).toBe(
      true,
    );

    await finish({ success: true });
  });

  test("失敗したら止めるのを解き、閉じられるように戻る", async () => {
    // 解き忘れると、失敗の後に盤も Esc も覆いも効かなくなる
    const onClose = vi.fn();
    render(<EditorInModal onClose={onClose} />);
    const finish = pressCreatePending();

    await finish({ success: false, error: DENIED });

    expect(boardFace().classList.contains("is-busy")).toBe(false);
    expect(boardFace().hasAttribute("inert")).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成" }).disabled).toBe(false);

    fireEvent.click(document.querySelector<HTMLElement>(".modal__overlay")!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("失敗の後は Esc の優先順へ戻る", async () => {
    // 優先順0 に残ると、掴んだ駒を Esc で離せない
    render(<EditorInModal />);
    const finish = pressCreatePending();
    await finish({ success: false, error: DENIED });

    fireEvent.click(square(7, 7));
    fireEvent.keyDown(square(5, 5), { key: "Escape" });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(false);
  });
});
