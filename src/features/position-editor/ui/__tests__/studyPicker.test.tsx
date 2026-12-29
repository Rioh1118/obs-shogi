// @vitest-environment happy-dom
import { describe, expect, test, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { EditorInModal } from "@/features/position-editor/ui/__tests__/editorInModal";

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile: vi.fn(), fileTree: null }),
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

afterEach(cleanup);

const TSUME = "4k4/9/9/9/9/9/9/9/9 b G 1";
const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

function position(over: Partial<StudyPosition> = {}): StudyPosition {
  return {
    id: "sp1",
    sfen: HIRATE,
    label: "角換わり",
    description: "",
    state: "active",
    tags: ["角換わり"],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...over,
  };
}

const openPicker = (positions: StudyPosition[]) => {
  render(<EditorInModal studyPositions={positions} />);
  fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));
};

const rows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".pos-editor__picker-row"),
];

const select = (row: HTMLElement) => fireEvent.click(row);
const confirm = (row: HTMLElement) => fireEvent.click(row, { detail: 2 });
const boardPieces = (): number => document.querySelectorAll(".pos-editor__square .piece").length;
const onBoardFace = (): boolean =>
  document.querySelector(".pos-editor__main:not([hidden]) .pos-editor__board") !== null;

describe("パネルの出入り", () => {
  test("「課題局面から」で一覧に入る", () => {
    openPicker([position()]);
    expect(onBoardFace()).toBe(false);
    expect(rows()).toHaveLength(1);
  });

  test("**押した時点では種が載らない。** パネルが変わるだけ", () => {
    openPicker([position()]);
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(boardPieces()).toBe(40);
  });

  test("「戻る」で盤のパネルへ帰る", () => {
    openPicker([position()]);
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(onBoardFace()).toBe(true);
  });
});

describe("行を押す", () => {
  test("1回目では載らない。2回目で載って盤のパネルへ戻る", () => {
    openPicker([position({ sfen: TSUME })]);

    select(rows()[0]!);
    expect(onBoardFace()).toBe(false);

    confirm(rows()[0]!);
    expect(onBoardFace()).toBe(true);
    expect(boardPieces()).toBe(1);
  });

  test("選んでいない行の2回目は、選ぶだけ", () => {
    openPicker([position({ sfen: HIRATE }), position({ id: "sp2", sfen: TSUME })]);

    select(rows()[0]!);
    confirm(rows()[1]!);

    expect(onBoardFace()).toBe(false);
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
  });

  test("確定ボタンは無い", () => {
    openPicker([position()]);
    expect(screen.queryByRole("button", { name: "この局面にする" })).toBeNull();
    expect(screen.queryByRole("button", { name: "決定" })).toBeNull();
  });

  test("読めない SFEN の行は盤へ戻さない", () => {
    openPicker([position({ sfen: "これは SFEN ではない" })]);
    select(rows()[0]!);
    confirm(rows()[0]!);
    expect(onBoardFace()).toBe(false);
  });

  test("読めない SFEN の行は、押す前に沈む", () => {
    openPicker([position({ sfen: "これは SFEN ではない" })]);
    expect(rows()[0]!.getAttribute("aria-disabled")).toBe("true");
    expect(rows()[0]!.classList.contains("is-broken")).toBe(true);
    expect(screen.getByText("読めません")).toBeTruthy();
  });

  test("読めない行を選んでも、盤の絵を待たせ続けない", () => {
    openPicker([position({ sfen: "これは SFEN ではない" })]);
    expect(screen.queryByText("局面を読み込み中…")).toBeNull();
    expect(
      screen.getByText(
        "この課題局面は盤に載せられません。保存されている局面の綴りが壊れています。",
      ),
    ).toBeTruthy();
  });

  test("持ち駒も一緒に載る", () => {
    openPicker([position({ sfen: TSUME })]);
    select(rows()[0]!);
    confirm(rows()[0]!);
    expect(document.querySelectorAll(".pos-editor__stack-piece")).toHaveLength(1);
  });
});

describe("選ぶ", () => {
  test("パネルに入った時点で先頭の行が選ばれている", () => {
    openPicker([position({ sfen: TSUME }), position({ id: "sp2", sfen: HIRATE })]);
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("下見の盤は手番を出す", () => {
    openPicker([position({ sfen: HIRATE.replace(" b ", " w ") })]);
    expect(screen.getByText("☖ 後手番")).toBeTruthy();
  });

  test("ホバーでは動かない", () => {
    openPicker([position(), position({ id: "sp2", label: "四間飛車" })]);
    fireEvent.mouseEnter(rows()[1]!);
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("1回押すと選びが移る", () => {
    openPicker([position(), position({ id: "sp2", label: "四間飛車" })]);
    select(rows()[1]!);
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
  });

  test("パネルに入った時点で ↑↓ が効く", () => {
    openPicker([position(), position({ id: "sp2", label: "四間飛車" })]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
  });

  test("↑↓ で選びが移る", () => {
    openPicker([position(), position({ id: "sp2", label: "四間飛車" })]);
    const face = document.querySelector<HTMLElement>(".pos-editor__picker")!;

    fireEvent.keyDown(face, { key: "ArrowDown" });
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(face, { key: "ArrowUp" });
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("↑↓ で移った行を見える所へ流す", () => {
    const scrolled: string[] = [];
    const spy = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (
      this: HTMLElement,
    ) {
      scrolled.push(this.id);
    });
    openPicker([position(), position({ id: "sp2", label: "四間飛車" })]);
    const face = document.querySelector<HTMLElement>(".pos-editor__picker")!;
    scrolled.length = 0;

    fireEvent.keyDown(face, { key: "ArrowDown" });

    expect(scrolled).toEqual([rows()[1]!.id]);
    spy.mockRestore();
  });

  test("↑↓ は一覧の端で止まる", () => {
    openPicker([position()]);
    const face = document.querySelector<HTMLElement>(".pos-editor__picker")!;
    fireEvent.keyDown(face, { key: "ArrowUp" });
    fireEvent.keyDown(face, { key: "ArrowDown" });
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("↑↓ で選んで Enter で載る", () => {
    openPicker([position({ sfen: HIRATE }), position({ id: "sp2", sfen: TSUME })]);
    const face = document.activeElement!;
    fireEvent.keyDown(face, { key: "ArrowDown" });
    fireEvent.keyDown(face, { key: "Enter" });

    expect(onBoardFace()).toBe(true);
    expect(boardPieces()).toBe(1);
  });

  test("読めない行では Enter も効かない", () => {
    openPicker([position({ sfen: "これは SFEN ではない" })]);
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(onBoardFace()).toBe(false);
  });

  test("検索欄の ↑↓ は選びを動かさない", () => {
    openPicker([position(), position({ id: "sp2", label: "四間飛車" })]);
    fireEvent.keyDown(screen.getByLabelText("課題局面を検索"), { key: "ArrowDown" });
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("選んだだけでは載らない", () => {
    openPicker([position({ sfen: TSUME })]);
    select(rows()[0]!);
    expect(onBoardFace()).toBe(false);
  });
});

describe("絞り込み", () => {
  const many = [
    position({ id: "a", label: "角換わり", state: "active", tags: ["角換わり"] }),
    position({ id: "b", label: "四間飛車", state: "inbox", tags: ["振り飛車"] }),
    position({ id: "c", label: "", description: "3手詰", state: "done", tags: [] }),
  ];

  test("ラベルで絞る", () => {
    openPicker(many);
    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "四間" } });
    expect(rows()).toHaveLength(1);
  });

  test("メモでも絞る", () => {
    openPicker(many);
    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "3手詰" } });
    expect(rows()).toHaveLength(1);
  });

  test("タグでも絞る", () => {
    openPicker(many);
    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "振り飛車" } });
    expect(rows()).toHaveLength(1);
  });

  test("状態で絞る", () => {
    openPicker(many);
    fireEvent.click(document.querySelector<HTMLElement>("#pos-editor-study-state")!);
    fireEvent.click(screen.getByRole("option", { name: "未整理" }));
    expect(rows()).toHaveLength(1);
  });

  test("絞って行が減っても、選びが一覧の外に残らない", () => {
    openPicker(many);
    const face = document.querySelector<HTMLElement>(".pos-editor__picker")!;
    fireEvent.keyDown(face, { key: "ArrowDown" });
    fireEvent.keyDown(face, { key: "ArrowDown" });

    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "四間" } });
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("絞り込んでも、選びは同じ行に留まる", () => {
    openPicker([
      position({ id: "a", label: "序盤" }),
      position({ id: "b", label: "中盤の研究" }),
      position({ id: "c", label: "終盤の研究" }),
    ]);
    select(rows()[2]!);

    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "研究" } });
    expect(rows()).toHaveLength(2);
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
  });

  test("条件に合わなければ、そう書く", () => {
    openPicker(many);
    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "存在しない" } });
    expect(screen.getByText("この条件に合う課題局面はありません。")).toBeTruthy();
  });

  test("1件も無ければ別の文で言う", () => {
    openPicker([]);
    expect(screen.getByText("課題局面がまだありません。")).toBeTruthy();
  });
});

describe("一覧の行とキー", () => {
  const face = () => document.querySelector<HTMLElement>(".pos-editor__picker")!;
  const three = () => [
    position({ id: "a", label: "序盤" }),
    position({ id: "b", label: "" }),
    position({ id: "c", label: "終盤" }),
  ];

  test("選択した行を `aria-activedescendant` で示す", () => {
    openPicker(three());
    fireEvent.keyDown(face(), { key: "ArrowDown" });

    expect(
      screen.getByRole("listbox", { name: "課題局面" }).getAttribute("aria-activedescendant"),
    ).toBe(rows()[1]!.id);
  });

  test("ラベルがない課題局面は「（タイトルなし）」と表示する", () => {
    openPicker(three());
    expect(rows()[1]!.textContent).toContain("（タイトルなし）");
  });

  test("最後の行で ↓ を押しても、最後の行を選択したままにする", () => {
    openPicker(three());
    for (let i = 0; i < 4; i++) fireEvent.keyDown(face(), { key: "ArrowDown" });

    expect(rows()[2]!.getAttribute("aria-selected")).toBe("true");
  });

  test("修飾キーと同時に押した ↓ では、選択を変えない", () => {
    openPicker(three());
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      fireEvent.keyDown(face(), { key: "ArrowDown", [modifier]: true });
      expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
    }
  });

  test("読めない SFEN の行は、押しても選択しない", () => {
    openPicker([position(), position({ id: "b", sfen: "これは SFEN ではない" })]);
    select(rows()[1]!);

    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("検索する語の前後の空白を除いて絞り込む", () => {
    openPicker(three());
    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: " 終盤 " } });

    expect(rows()).toHaveLength(1);
  });
});
