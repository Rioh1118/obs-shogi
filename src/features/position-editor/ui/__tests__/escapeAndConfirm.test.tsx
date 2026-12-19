// @vitest-environment happy-dom
import { describe, expect, test, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { StudyPosition } from "@/entities/study-positions/model/types";

/**
 * Esc の優先順と、組みかけを捨てる確認（状態遷移表の X10 / X13）。
 *
 * **優先順が1つずれると、組んだものが黙って消えるか、逆に何も組んでいないのに
 * 毎回確認が出て、確認そのものが読まれなくなる。**
 */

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
// **見えているかで判定する。** 課題局面のパネルへ移っても盤とフォームは木に残る
// （外すと打った入力が消える）ので、有無ではパネルを判定できない
const onBoardFace = (): boolean =>
  document.querySelector(".pos-editor__main:not([hidden]) .pos-editor__board") !== null;

/**
 * Esc を押して、タブが処理したか（＝モーダルへ届かせなかったか）を返す
 *
 * **升から撃つ。** ハンドラはタブのコンテナに付いているので、コンテナそのものへ直に撃つと
 * 「焦点がタブの外にあっても処理できた」ように見えてしまう。実際の経路は
 * 「押した升 → タブのコンテナ」の泡立ちなので、そちらを通す。
 */
const pressEscape = (from: HTMLElement = square(5, 5)): boolean => {
  const dispatched = fireEvent.keyDown(from, { key: "Escape" });
  // `fireEvent` は `preventDefault()` されると false を返す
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

    // 課題局面のパネルには升が無いので、一覧の中から撃つ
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
    // 処理するものが無いときはタブが何もせず、親の `Modal` が受けて閉じる
    onClose.mockClear();
    render(<EditorInModal onClose={onClose} />);
    pressEscape();
    expect(confirm()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("優先順4 の確認は、モーダルを閉じる前に出る", () => {
    // **Esc・覆いの押下・「キャンセル」のどれも同じ `requestClose` を通る。**
    // タブのハンドラだけで優先順4 を持つと、焦点がタブの外にある経路と覆いの押下が素通りする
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
    // 止められない書き込みの途中でモーダルごと消えると、失敗が出る先が無くなる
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

    // 組みかけなのに確認を出さない。止められないものを聞いても仕方がない
    expect(pressEscape()).toBe(true);
    expect(confirm()).toBeNull();

    await act(async () => {
      settle({ success: true });
    });
  });

  test("優先順0: 作成中は掴んでいる駒も離さない", async () => {
    // 作成中の Esc は優先順のどれにも落とさない。落ちると、止められない書き込みの途中で盤が動く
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
    // ここで降ろすと、確認のモーダルが `defaultPrevented` を見て閉じなくなる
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
    // 掴んだまま移ると、パネルの上の Esc が見えない駒を離すだけになり、盤へ戻れない
    render(<EditorInModal studyPositions={[STUDY]} />);
    fireEvent.click(square(7, 7));
    fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));

    expect(pressEscape(document.querySelector<HTMLElement>(".pos-editor__picker")!)).toBe(true);
    expect(onBoardFace()).toBe(true);
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(false);
  });

  test("変換中の Escape は処理しない", () => {
    // 変換中の Escape は「変換を取り消す」であって、Esc として処理する合図ではない
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));

    fireEvent.keyDown(square(5, 5), { key: "Escape", isComposing: true });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);
  });

  test("変換を確定した直後の Escape（keyCode 229）も処理しない", () => {
    // WebKit は `compositionend` を keydown より先に出す。その keydown は `isComposing` が偽で keyCode が 229
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));

    fireEvent.keyDown(square(5, 5), { key: "Escape", isComposing: false, keyCode: 229 });
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);
  });

  test("タブのコンテナが焦点を持てる", () => {
    // **持てないと優先順が1つも通らない。** 升も駒台も焦点を持てないので、押すと
    // ブラウザは最も近い焦点を持てる祖先へ焦点を移す。タブのコンテナが持てなければ
    // その祖先は `Modal` のカード（タブの外）になり、合成イベントの経路から外れる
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
    // 聞きすぎると、聞かれること自体が意味を失う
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
    expect(square(7, 7).querySelector(".piece")).toBeNull(); // 動かしたまま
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
    // 一覧は2回押して確定する（1回目で選び、2回目で載る）
    const row = document.querySelector<HTMLElement>(".pos-editor__picker-row")!;
    fireEvent.click(row);
    fireEvent.click(row, { detail: 2 });

    expect(screen.getByText("組んだ局面は保存されません。")).toBeTruthy();
    // 押した瞬間には載らない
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
    // 戻る側は、モーダルごと閉じるフォームの「キャンセル」と別の語にする。
    // 「組み続ける」にもしない —— 貼りかけだけを捨てるとき、利用者は組んでいない
    expect(screen.getByRole("button", { name: "閉じない" })).toBeTruthy();
  });
});
