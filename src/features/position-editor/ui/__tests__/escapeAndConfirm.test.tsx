// @vitest-environment happy-dom
import { describe, expect, test, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { StudyPosition } from "@/entities/study-positions/model/types";

const createNewFile = vi.fn();
const dir = (name: string, path: string): FileTreeNode => ({
  id: path,
  name,
  path,
  isDirectory: true,
  children: [],
});

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile, fileTree: dir("root", "/root") }),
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

const STUDY: StudyPosition = {
  id: "sp1",
  sfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1",
  label: "3手詰",
  description: "",
  state: "inbox",
  tags: [],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  createNewFile.mockReset();
  createNewFile.mockResolvedValue({ success: true });
});
afterEach(cleanup);

const onClose = vi.fn();

const square = (x: number, y: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `.pos-editor__square[data-x="${x}"][data-y="${y}"]`,
  );
  if (!el) throw new Error(`升が無い: (${x}, ${y})`);
  return el;
};

const editor = (): HTMLElement => document.querySelector<HTMLElement>(".pos-editor")!;
const confirm = (): HTMLElement | null => document.querySelector(".confirm-dialog");
const onBoardFace = (): boolean =>
  document.querySelector(".pos-editor__main:not([hidden]) .pos-editor__board") !== null;

const pressEscape = (from: HTMLElement = square(5, 5)): boolean => {
  const dispatched = fireEvent.keyDown(from, { key: "Escape" });
  return !dispatched;
};

const makeDirty = () => {
  fireEvent.click(square(7, 7));
  fireEvent.click(square(7, 6));
};

describe("Esc の優先順", () => {
  test("優先順2: 掴んでいる駒を離す。モーダルへは届かせない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));

    expect(pressEscape()).toBe(true);
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(false);
  });

  test("優先順2 は組みかけより先。離すだけで確認は出ない", () => {
    render(<EditorInModal />);
    makeDirty();
    fireEvent.click(square(2, 7));

    pressEscape();
    expect(confirm()).toBeNull();
  });

  test("優先順3: 課題局面のパネルから盤へ戻る", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));
    expect(onBoardFace()).toBe(false);

    expect(pressEscape(document.querySelector<HTMLElement>(".pos-editor__picker-rows")!)).toBe(
      true,
    );
    expect(onBoardFace()).toBe(true);
  });

  test("優先順4: 組みかけなら確認が出る", () => {
    render(<EditorInModal />);
    makeDirty();

    expect(pressEscape()).toBe(true);
    expect(screen.getByText("組んだ局面は保存されません。")).toBeTruthy();
  });

  test("優先順5: 組みかけでなければモーダルが閉じる", () => {
    onClose.mockClear();
    render(<EditorInModal onClose={onClose} />);
    pressEscape();
    expect(confirm()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("優先順4 の確認は、モーダルを閉じる前に出る", () => {
    onClose.mockClear();
    render(<EditorInModal onClose={onClose} />);
    makeDirty();
    pressEscape();
    expect(confirm()).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("覆いを押しても確認を通る", () => {
    onClose.mockClear();
    render(<EditorInModal onClose={onClose} />);
    makeDirty();
    fireEvent.click(document.querySelector<HTMLElement>(".modal__overlay")!);

    expect(confirm()).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("「キャンセル」を押しても確認を通る", () => {
    onClose.mockClear();
    render(<EditorInModal onClose={onClose} />);
    makeDirty();
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(confirm()).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("作成中は閉じない。覆いを押しても消えない", () => {
    render(<EditorInModal onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("ファイル名"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    onClose.mockClear();
    fireEvent.click(document.querySelector<HTMLElement>(".modal__overlay")!);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("優先順0: 作成中は無視する", async () => {
    let settle: (v: unknown) => void = () => undefined;
    createNewFile.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    render(<EditorInModal />);
    makeDirty();
    fireEvent.change(screen.getByLabelText("ファイル名"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    expect(pressEscape()).toBe(true);
    expect(confirm()).toBeNull();

    await act(async () => {
      settle({ success: true });
    });
  });

  test("優先順0: 作成中は掴んでいる駒も離さない", async () => {
    let settle: (v: unknown) => void = () => undefined;
    createNewFile.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.change(screen.getByLabelText("ファイル名"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    expect(pressEscape()).toBe(true);
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);

    await act(async () => {
      settle({ success: true });
    });
  });

  test("優先順1: 確認の中の Esc は確認を閉じ、組みかけを残す", () => {
    render(<EditorInModal onClose={onClose} />);
    makeDirty();
    fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-handicap")!);
    fireEvent.click(screen.getByRole("option", { name: "二枚落ち" }));
    expect(confirm()).not.toBeNull();

    fireEvent.keyDown(confirm()!, { key: "Escape" });

    expect(confirm()).toBeNull();
    expect(square(7, 6).querySelector(".piece")).not.toBeNull();
  });

  test("課題局面のパネルへ移ると、掴んでいる駒は離れる", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    fireEvent.click(square(7, 7));
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));

    expect(pressEscape(document.querySelector<HTMLElement>(".pos-editor__picker")!)).toBe(true);
    expect(onBoardFace()).toBe(true);
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(false);
  });

  test("変換中の Escape は処理しない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));

    fireEvent.keyDown(square(5, 5), { key: "Escape", isComposing: true });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);
  });

  test("変換を確定した直後の Escape（keyCode 229）も処理しない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));

    fireEvent.keyDown(square(5, 5), { key: "Escape", isComposing: false, keyCode: 229 });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);
  });

  test("タブのコンテナが焦点を持てる", () => {
    render(<EditorInModal />);
    expect(editor().tabIndex).toBe(-1);
  });

  test("課題局面のパネルでもコンテナが焦点を持てる", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));
    expect(editor().tabIndex).toBe(-1);
  });
});

describe("捨てる確認", () => {
  test("組みかけでなければ出さない", () => {
    render(<EditorInModal />);
    fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-handicap")!);
    fireEvent.click(screen.getByRole("option", { name: "二枚落ち" }));

    expect(confirm()).toBeNull();
    expect(document.querySelectorAll(".pos-editor__square .piece")).toHaveLength(38);
  });

  test("「閉じない」で組みかけが残る", () => {
    render(<EditorInModal />);
    makeDirty();
    pressEscape();

    fireEvent.click(screen.getByRole("button", { name: "閉じない" }));
    expect(confirm()).toBeNull();
    expect(square(7, 7).querySelector(".piece")).toBeNull();
  });

  test("「捨てる」で保留した操作が走る", () => {
    render(<EditorInModal onClose={onClose} />);
    makeDirty();
    pressEscape();

    fireEvent.click(screen.getByRole("button", { name: "捨てる" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("種を選び直すときも同じ確認を通る", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    makeDirty();
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));
    const row = document.querySelector<HTMLElement>(".pos-editor__picker-row")!;
    fireEvent.click(row);
    fireEvent.click(row, { detail: 2 });

    expect(screen.getByText("組んだ局面は保存されません。")).toBeTruthy();
    expect(onBoardFace()).toBe(false);
  });

  test("課題局面を「捨てる」で載せると盤へ戻る", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    makeDirty();
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));
    const row = document.querySelector<HTMLElement>(".pos-editor__picker-row")!;
    fireEvent.click(row);
    fireEvent.click(row, { detail: 2 });
    fireEvent.click(screen.getByRole("button", { name: "捨てる" }));

    expect(onBoardFace()).toBe(true);
    expect(document.querySelectorAll(".pos-editor__square .piece")).toHaveLength(2);
  });

  test("実行する側は「捨てる」。用途を決めつけない文言にする", () => {
    render(<EditorInModal />);
    makeDirty();
    pressEscape();

    expect(screen.getByRole("button", { name: "捨てる" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "削除する" })).toBeNull();
    expect(screen.getByRole("button", { name: "閉じない" })).toBeTruthy();
  });
});

describe("元にする局面を変更する確認", () => {
  const openStudyConfirm = () => {
    makeDirty();
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));
    const row = document.querySelector<HTMLElement>(".pos-editor__picker-row")!;
    fireEvent.click(row);
    fireEvent.click(row, { detail: 2 });
  };

  test("別の手合割では、手合割を配置すると局面を削除することを示し、「捨てる」で確認を閉じて配置する", () => {
    render(<EditorInModal />);
    makeDirty();
    fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-handicap")!);
    fireEvent.click(screen.getByRole("option", { name: "二枚落ち" }));

    expect(
      screen.getByText("別の手合割を載せると、いま組んでいる局面は削除されます。"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "捨てる" }));

    expect(confirm()).toBeNull();
    expect(document.querySelectorAll(".pos-editor__square .piece")).toHaveLength(38);
  });

  test("課題局面では、課題局面を配置すると局面を削除することを示す", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    openStudyConfirm();

    expect(
      screen.getByText("この課題局面を載せると、いま組んでいる局面は削除されます。"),
    ).toBeTruthy();
  });

  test("課題局面の確認の中の Escape は、確認だけを閉じて、一覧を表示したままにする", () => {
    render(<EditorInModal studyPositions={[STUDY]} />);
    openStudyConfirm();

    fireEvent.keyDown(confirm()!, { key: "Escape" });

    expect(confirm()).toBeNull();
    expect(onBoardFace()).toBe(false);
  });
});

test("課題局面の一覧の Escape では、モーダルを閉じない", () => {
  onClose.mockClear();
  render(<EditorInModal onClose={onClose} studyPositions={[STUDY]} />);
  fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));

  pressEscape(document.querySelector<HTMLElement>(".pos-editor__picker")!);

  expect(onClose).not.toHaveBeenCalled();
});

test("修飾キーと同時に押した Escape では、選択した駒を解除しない", () => {
  render(<EditorInModal />);
  fireEvent.click(square(7, 7));

  for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
    fireEvent.keyDown(square(5, 5), { key: "Escape", [modifier]: true });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);
  }
});
