// @vitest-environment happy-dom
import { describe, expect, test, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { EditorInModal } from "@/features/position-editor/ui/__tests__/editorInModal";

/**
 * 課題局面から種を選ぶ（状態遷移表の X6 / X8）。
 *
 * **確定ボタンは無い。行を押した瞬間に載って盤のパネルへ戻る。**
 */

// 組むタブはファイルを作る hook（`useFileTree`）を持つ。ここで見たいのは盤の側なので、
// 保存先が無い状態に固定する（作成そのものは `createForm.test.tsx` が見る）
vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile: vi.fn(), fileTree: null }),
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

/** 選ぶ（1回目） */
const select = (row: HTMLElement) => fireEvent.click(row);
/** 載せる（選んだ行をもう1回） */
const confirm = (row: HTMLElement) => fireEvent.click(row, { detail: 2 });
const boardPieces = (): number => document.querySelectorAll(".pos-editor__square .piece").length;
// **見えているかで判定する。** 課題局面のパネルへ移っても盤とフォームは木に残る
// （外すと打った入力が消える）ので、有無ではパネルを判定できない
const onBoardFace = (): boolean =>
  document.querySelector(".pos-editor__main:not([hidden]) .pos-editor__board") !== null;

describe("パネルの出入り", () => {
  test("「課題局面から」で一覧に入る", () => {
    openPicker([position()]);
    expect(onBoardFace()).toBe(false);
    expect(rows()).toHaveLength(1);
  });

  test("**押した時点では種が載らない。** パネルが変わるだけ", () => {
    // 載せるのを行の押下に寄せないと、捨てた直後の盤に何が残るか決まらない
    openPicker([position()]);
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(boardPieces()).toBe(40); // 平手のまま
  });

  test("「戻る」で盤のパネルへ帰る", () => {
    openPicker([position()]);
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(onBoardFace()).toBe(true);
  });
});

describe("行を押す", () => {
  test("1回目では載らない。2回目で載って盤のパネルへ戻る", () => {
    // **「ちょっと見たいだけ」を押下で表せること。** 1回で載ると、
    // 見るために押した利用者が組みかけを捨てる確認に当たる
    openPicker([position({ sfen: TSUME })]);

    select(rows()[0]!);
    expect(onBoardFace()).toBe(false);

    confirm(rows()[0]!);
    expect(onBoardFace()).toBe(true);
    expect(boardPieces()).toBe(1);
  });

  test("選んでいない行の2回目は、選ぶだけ", () => {
    // `detail >= 2` だけを見ると、別の行を押した直後の2打目が
    // **1度しか押していない行**の確定として届く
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
    // 黙って盤へ戻すと、種が変わっていないのに別の局面が載ったように見える。
    // 一覧に留めれば、その行が選べないことが画面から読める
    openPicker([position({ sfen: "これは SFEN ではない" })]);
    select(rows()[0]!);
    confirm(rows()[0]!);
    expect(onBoardFace()).toBe(false);
  });

  test("読めない SFEN の行は、押す前に沈む", () => {
    // **押しても何も起きない行を作らない**（不変条件2）。
    // `study_positions.json` は Rust 側に SFEN の検査が無いので、読めない綴りが入りうる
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
    // **盤の絵からは読み取れない。** 種として載せたあと最初に指すのがどちらかが
    // 決まる値なので、選ぶ前に見えている必要がある
    openPicker([position({ sfen: HIRATE.replace(" b ", " w ") })]);
    expect(screen.getByText("☖ 後手番")).toBeTruthy();
  });

  test("ホバーでは動かない", () => {
    // 通り過ぎただけでプレビューが変わると、見たい局面に辿り着けない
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
    // 焦点を移さないと、押した「課題局面から」が消えたあと `Modal` が焦点を
    // タブへ引き戻し、一覧のハンドラが合成イベントの経路から外れる。
    // **焦点のある場所から撃つ** —— ハンドラへ直に撃つと、この形は見えない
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

  // 一覧にフォーカスは無い（`aria-activedescendant`）ので、ブラウザは選んだ行へ流さない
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
    // **鍵盤で始めたら鍵盤で終われること。** 下見だけできて決める操作が無いと、
    // 鍵盤だけの利用者は種を1つも選べない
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
    // キャレット移動と IME の候補操作を奪わない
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
    // 外に出たまま ↑↓ を押すと、何も無い場所を指したままプレビューが空になる
    openPicker(many);
    const face = document.querySelector<HTMLElement>(".pos-editor__picker")!;
    fireEvent.keyDown(face, { key: "ArrowDown" });
    fireEvent.keyDown(face, { key: "ArrowDown" });

    fireEvent.change(screen.getByLabelText("課題局面を検索"), { target: { value: "四間" } });
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  test("絞り込んでも、選びは同じ行に留まる", () => {
    // **下見は行そのもので覚える。** 位置で覚えると、絞り込みで行が繰り上がったときに
    // 押してもいない別の局面へ黙って移る
    openPicker([
      position({ id: "a", label: "序盤" }),
      position({ id: "b", label: "中盤の研究" }),
      position({ id: "c", label: "終盤の研究" }),
    ]);
    select(rows()[2]!);

    // 先頭が落ちて3件→2件。位置で覚えていると、2番目を指したまま一覧の外に出る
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
    // ここから登録する導線が無いので「登録してください」と書かない
    openPicker([]);
    expect(screen.getByText("課題局面がまだありません。")).toBeTruthy();
  });
});
