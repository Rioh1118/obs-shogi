// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import type { KifuListSlot } from "@/features/study-positions-manager/ui/StudyPositionsManager";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const closeModal = vi.fn();
const openModal = vi.fn();
const params: { modal?: string; returnTo?: string } = {};

vi.mock(
  "@/shared/lib/router/useURLParams",
  () =>
    ({
      useURLParams: () =>
        ({ params, closeModal, openModal }) as unknown as ReturnType<
          typeof import("@/shared/lib/router/useURLParams").useURLParams
        >,
    }) satisfies typeof import("@/shared/lib/router/useURLParams"),
);

const deletePosition = vi.fn();
const updatePosition = vi.fn();
let positions: StudyPosition[] = [];
let isLoaded = true;
let error: string | null = null;

vi.mock("@/entities/study-positions/model/useStudyPositions", () => {
  const mocked = {
    useStudyPositions: () =>
      ({
        state: { positions, isLoaded, error },
        deletePosition,
        updatePosition,
        findBySfen: (sfen: string) => positions.find((p) => p.sfen === sfen) ?? null,
      }) as unknown as ReturnType<
        typeof import("@/entities/study-positions/model/useStudyPositions").useStudyPositions
      >,
  };
  return mocked satisfies typeof import("@/entities/study-positions/model/useStudyPositions");
});

const { default: Screen } =
  await import("@/features/study-positions-manager/ui/StudyPositionsManagerModal");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

const slots: KifuListSlot[] = [];
const slot = () => slots[slots.length - 1];

function StudyPositionsManagerModal() {
  const renderKifuList = (next: KifuListSlot) => {
    slots.push(next);
    return <p>{next.isExpanded ? "全部の棋譜" : "一部の棋譜"}</p>;
  };
  return <Screen renderKifuList={renderKifuList} />;
}

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const AFTER_76 = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
const AFTER_34 = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3";

function position(
  over: Partial<StudyPosition> & Pick<StudyPosition, "id" | "sfen">,
): StudyPosition {
  return {
    label: "",
    description: "",
    state: "inbox",
    tags: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...over,
  };
}

const KAKU = position({
  id: "kaku",
  sfen: HIRATE,
  label: "角換わり",
  description: "腰掛銀の急所",
  state: "active",
  tags: ["角換わり", "急所"],
  createdAt: "2026-01-02T00:00:00Z",
  updatedAt: "2026-01-03T00:00:00Z",
});
const YAGURA = position({
  id: "yagura",
  sfen: AFTER_76,
  label: "矢倉",
  description: "",
  state: "active",
  tags: ["矢倉", "急所"],
  createdAt: "2026-01-03T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
});
const FURI = position({
  id: "furi",
  sfen: AFTER_34,
  label: "四間飛車",
  description: "",
  state: "done",
  tags: ["振り飛車"],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
});

beforeEach(() => {
  params.modal = "study-positions";
  params.returnTo = undefined;
  positions = [KAKU, YAGURA, FURI];
  isLoaded = true;
  error = null;
  slots.length = 0;
  closeModal.mockReset();
  openModal.mockReset();
  deletePosition.mockReset();
  updatePosition.mockReset();
  render(<KeybindingReceiver />);
});
afterEach(cleanup);

const list = () => screen.getByRole("listbox", { name: "課題局面一覧" });
const rowLabels = () =>
  within(list())
    .queryAllByRole("option")
    .map((row) => row.querySelector(".sp-list-item__label")?.textContent);
const selectedLabel = () =>
  within(list())
    .getAllByRole("option")
    .find((row) => row.getAttribute("aria-selected") === "true")
    ?.querySelector(".sp-list-item__label")?.textContent;
const detailTitle = () => document.querySelector(".sp-detail__title")?.textContent;
const searchInput = () =>
  screen.getByPlaceholderText<HTMLInputElement>("タイトル、メモ、タグで検索");
const root = () => screen.getByRole("region", { name: "課題局面" });

function type(value: string) {
  fireEvent.change(searchInput(), { target: { value } });
}

const openMenu = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}: `) }));
const pick = (menu: string, item: RegExp) => {
  openMenu(menu);
  fireEvent.click(
    screen.getByRole(/タグ/.test(menu) ? "menuitemcheckbox" : "menuitemradio", { name: item }),
  );
};
const count = () => document.querySelector(".sp-manager__count")?.textContent;

function key(target: Element, k: string, init: KeyboardEventInit = {}) {
  const code = /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : k;
  return fireEvent.keyDown(target, { key: k, code, ...init });
}

const confirmButton = () =>
  within(screen.getByRole("dialog", { name: /削除しますか/ })).getByRole("button", {
    name: "削除",
  });

describe("StudyPositionsManagerModal", () => {
  test("開いていなければ何も描かない", () => {
    params.modal = undefined;
    render(<StudyPositionsManagerModal />);

    expect(document.querySelector(".sp-manager")).toBeNull();
  });

  test("開いたときのフォーカスは全体に入り、何も押さなくても矢印が効く", () => {
    render(<StudyPositionsManagerModal />);

    expect(document.activeElement).toBe(root());
    key(document.activeElement!, "ArrowDown");
    expect(selectedLabel()).toBe("四間飛車");
  });

  test("選んだ行だけを塗る", () => {
    render(<StudyPositionsManagerModal />);

    const rows = within(list())
      .getAllByRole("option")
      .filter((row) => row.className.includes("sp-list-item--selected"));
    expect(rows.map((row) => row.querySelector(".sp-list-item__label")?.textContent)).toEqual([
      "角換わり",
    ]);
  });

  test("詳細は、タイトル・状態とタグ・メモ・手数と更新日を出す", () => {
    positions = [{ ...KAKU, sfen: AFTER_76 }];
    render(<StudyPositionsManagerModal />);

    expect(detailTitle()).toBe("角換わり");
    expect(
      [...document.querySelectorAll(".sp-detail__labels > span")].map((s) => s.textContent),
    ).toEqual(["研究中", "角換わり", "急所"]);
    expect(document.querySelector(".sp-detail__memo")?.textContent).toBe("腰掛銀の急所");
    expect(document.querySelector(".sp-detail__meta")?.textContent).toMatch(
      /^2手目更新 2026-01-0\d$/,
    );
  });

  test("メモが無い局面では、無いことを書く", () => {
    positions = [{ ...KAKU, tags: [], description: "" }];
    render(<StudyPositionsManagerModal />);

    expect(document.querySelector(".sp-detail__memo")).toBeNull();
    expect(screen.getByText("メモはありません")).toBeTruthy();
  });

  test("タグを選ぶと、ボタンに選んだ数を出す", () => {
    render(<StudyPositionsManagerModal />);
    const button = () => screen.getByRole("button", { name: /^タグ: / });
    expect(button().textContent).toBe("タグ");

    pick("タグ", /^急所/);
    expect(button().textContent).toBe("タグ（1）");
    const item = screen.getByRole("menuitemcheckbox", { name: /^急所/ });
    expect(item.getAttribute("aria-checked")).toBe("true");
  });

  test("並べ替えのメニューは、いまの順だけに印を付けて、そこにフォーカスを入れる", () => {
    render(<StudyPositionsManagerModal />);
    openMenu("並べ替え");

    const on = screen
      .getAllByRole("menuitemradio")
      .filter((item) => item.getAttribute("aria-checked") === "true");
    expect(on.map((item) => item.textContent)).toEqual(["新しい順"]);
    expect(document.activeElement).toBe(on[0]);
  });

  test("既定は更新日の新しい順で、先頭を選ぶ", () => {
    render(<StudyPositionsManagerModal />);

    expect(rowLabels()).toEqual(["角換わり", "四間飛車", "矢倉"]);
    expect(selectedLabel()).toBe("角換わり");
    expect(detailTitle()).toBe("角換わり");
  });

  test("状態のメニューは絞り込む前の件数を出し、押すとその状態だけにする", () => {
    render(<StudyPositionsManagerModal />);
    type("角");
    openMenu("状態");
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual([
      "すべての状態3",
      "未整理0",
      "研究中2",
      "資料0",
      "完了1",
    ]);

    type("");
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^完了/ }));
    expect(rowLabels()).toEqual(["四間飛車"]);
    expect(screen.queryByRole("menu")).toBeNull();
    const button = screen.getByRole("button", { name: /^状態: / });
    expect(button.textContent).toBe("完了（1）");
    expect(document.activeElement).toBe(button);
  });

  test("本文の検索はラベル、メモ、タグを大文字小文字を区別せずに見る", () => {
    positions = [
      KAKU,
      position({ id: "en", sfen: AFTER_76, label: "Opening", updatedAt: "2026-01-02T00:00:00Z" }),
      FURI,
    ];
    render(<StudyPositionsManagerModal />);

    type("腰掛");
    expect(rowLabels()).toEqual(["角換わり"]);
    type("振り飛車");
    expect(rowLabels()).toEqual(["四間飛車"]);
    type("OPEN");
    expect(rowLabels()).toEqual(["Opening"]);
  });

  test("絞り込んでいる間だけ、全部の件数も出す", () => {
    render(<StudyPositionsManagerModal />);

    expect(count()).toBe("3件");
    type("急所");
    expect(count()).toBe("2件 / 3件");
    type("");
    pick("状態", /^研究中/);
    expect(count()).toBe("2件 / 3件");
  });

  test("タグは全部を満たす局面だけに絞り、件数は全部の課題局面から多い順に数える", () => {
    render(<StudyPositionsManagerModal />);
    type("矢倉");
    openMenu("タグ");
    expect(screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent)).toEqual([
      "急所2",
      "角換わり1",
      "矢倉1",
      "振り飛車1",
    ]);

    type("");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^急所/ }));
    expect(rowLabels()).toEqual(["角換わり", "矢倉"]);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^角換わり/ }));
    expect(rowLabels()).toEqual(["角換わり"]);
  });

  test("タグは8件まで出し、9件以上あれば語で全部から探せる", () => {
    positions = [{ ...KAKU, tags: ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "Ninth"] }];
    render(<StudyPositionsManagerModal />);
    openMenu("タグ");
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(8);

    fireEvent.change(screen.getByLabelText("タグを検索"), { target: { value: "nin" } });
    expect(screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent)).toEqual([
      "Ninth1",
    ]);
    fireEvent.change(screen.getByLabelText("タグを検索"), { target: { value: "無い" } });
    expect(screen.getByText("一致するタグがありません")).toBeTruthy();
  });

  test("タグが8件以下なら、検索の欄を出さない", () => {
    render(<StudyPositionsManagerModal />);
    openMenu("タグ");

    expect(screen.queryByLabelText("タグを検索")).toBeNull();
  });

  test("選んだタグはチップで外せる", () => {
    render(<StudyPositionsManagerModal />);
    pick("タグ", /^急所/);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^矢倉/ }));
    expect(rowLabels()).toEqual(["矢倉"]);

    fireEvent.click(screen.getByRole("button", { name: "矢倉を解除" }));
    expect(rowLabels()).toEqual(["角換わり", "矢倉"]);
  });

  test("メニューの Escape は、メニューだけを閉じて、ボタンにフォーカスを戻す", () => {
    render(<StudyPositionsManagerModal />);
    openMenu("タグ");

    key(document.activeElement!, "Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^タグ: / }));
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("メニューの中では矢印で項目を移り、一覧の選択は動かない", () => {
    render(<StudyPositionsManagerModal />);
    openMenu("状態");

    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement?.textContent).toBe("未整理0");
    key(document.activeElement!, "j");
    expect(selectedLabel()).toBe("角換わり");
  });

  test("並べ替えを選ぶと、その順に並べて一覧を閉じる", () => {
    render(<StudyPositionsManagerModal />);

    pick("並べ替え", /^古い順/);
    expect(rowLabels()).toEqual(["矢倉", "四間飛車", "角換わり"]);
    expect(screen.queryByRole("menu")).toBeNull();
    pick("並べ替え", /^作成日の新しい順/);
    expect(rowLabels()).toEqual(["矢倉", "角換わり", "四間飛車"]);
    pick("並べ替え", /^タイトル順/);
    expect(rowLabels()).toEqual(
      [...rowLabels()].sort((a, b) => (a ?? "").localeCompare(b ?? "", "ja")),
    );
    expect(screen.getByRole("button", { name: "並べ替え: タイトル順" })).toBeTruthy();
  });

  test("j / k と矢印で選択が動き、端で止まる", () => {
    render(<StudyPositionsManagerModal />);

    key(root(), "j");
    expect(selectedLabel()).toBe("四間飛車");
    key(root(), "ArrowDown");
    key(root(), "ArrowDown");
    expect(selectedLabel()).toBe("矢倉");
    key(root(), "k");
    expect(selectedLabel()).toBe("四間飛車");
    key(root(), "ArrowUp");
    key(root(), "ArrowUp");
    expect(selectedLabel()).toBe("角換わり");
  });

  test("入力欄の中では選択の鍵を扱わない", () => {
    render(<StudyPositionsManagerModal />);

    expect(key(searchInput(), "j")).toBe(true);
    expect(key(searchInput(), "ArrowDown")).toBe(true);
    expect(selectedLabel()).toBe("角換わり");
  });

  test("s は選んだ局面がある棋譜を全部出し、選択を移すと一部に戻る", () => {
    render(<StudyPositionsManagerModal />);
    key(root(), "j");
    expect(slot()).toMatchObject({ sfen: AFTER_34, isExpanded: false });

    expect(key(root(), "s")).toBe(false);
    expect(slot()).toMatchObject({ sfen: AFTER_34, isExpanded: true });
    key(root(), "j");
    expect(slot()).toMatchObject({ sfen: AFTER_76, isExpanded: false });
    expect(openModal).not.toHaveBeenCalled();
  });

  test("扱わない鍵は止めない", () => {
    render(<StudyPositionsManagerModal />);

    expect(key(root(), "x")).toBe(true);
    expect(openModal).not.toHaveBeenCalled();
  });

  test("⌘S と Ctrl+S では局面検索を開かない。修飾キーは割り当てと完全に一致したときだけ受ける", () => {
    render(<StudyPositionsManagerModal />);

    expect(key(root(), "s", { metaKey: true })).toBe(true);
    expect(key(root(), "s", { ctrlKey: true })).toBe(true);
    expect(key(root(), "ArrowDown", { altKey: true })).toBe(true);
    expect(openModal).not.toHaveBeenCalled();
    expect(selectedLabel()).toBe("角換わり");
  });

  test("「棋譜を作成」は、選んだ局面で画面を開き、戻り先を一覧にする", () => {
    render(<StudyPositionsManagerModal />);
    fireEvent.click(within(list()).getByText("矢倉"));

    fireEvent.click(screen.getByRole("button", { name: "棋譜を作成" }));
    expect(openModal).toHaveBeenLastCalledWith("create-file", {
      sfen: AFTER_76,
      returnTo: "study-positions",
    });
  });

  test.each(["局面ではない文字列", `position sfen ${HIRATE}`])(
    "局面を読み取れない課題局面（%s）では、読み取れないことを表示して、棋譜の作成だけを止める。編集と削除はできる",
    (sfen) => {
      positions = [
        { ...YAGURA, sfen },
        { ...KAKU, sfen },
      ];
      render(<StudyPositionsManagerModal />);

      expect(screen.getByRole("alert").textContent).toContain("局面を読み取れませんでした");
      const create = screen.getByRole<HTMLButtonElement>("button", { name: "棋譜を作成" });
      expect(create.disabled).toBe(true);
      fireEvent.click(create);
      expect(openModal).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "編集" }));
      expect(screen.getByLabelText<HTMLInputElement>("タイトル").value).toBe("角換わり");
      fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

      fireEvent.click(screen.getByRole("button", { name: "削除" }));
      expect(screen.getByText("「角換わり」を削除しますか？")).toBeTruthy();
    },
  );

  test("選んでいた局面が絞り込みで消えたら、先頭へ寄せ直す", () => {
    render(<StudyPositionsManagerModal />);
    fireEvent.click(within(list()).getByText("矢倉"));

    type("角");
    expect(selectedLabel()).toBe("角換わり");
    expect(detailTitle()).toBe("角換わり");

    type("");
    expect(selectedLabel()).toBe("角換わり");
  });

  test("削除の確認の中の矢印では、一覧の選択を動かさない", () => {
    render(<StudyPositionsManagerModal />);
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    key(screen.getByRole("button", { name: "キャンセル" }), "ArrowDown");

    expect(selectedLabel()).toBe("角換わり");
    expect(screen.getByText("「角換わり」を削除しますか？")).toBeTruthy();
  });

  test("削除の確認が上に重なっている間は、一覧のレジストリの操作（j）は効かない", () => {
    render(<StudyPositionsManagerModal />);
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    key(screen.getByRole("button", { name: "キャンセル" }), "j");

    expect(selectedLabel()).toBe("角換わり");
    expect(screen.getByText("「角換わり」を削除しますか？")).toBeTruthy();
  });

  test("検索の欄の Escape は、語があれば消して止め、無ければ対話を閉じる", () => {
    render(<StudyPositionsManagerModal />);
    type("角");

    key(searchInput(), "Escape");
    expect(searchInput().value).toBe("");
    expect(closeModal).not.toHaveBeenCalled();
    key(searchInput(), "Escape");
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("検索の欄で変換を取り消す Esc では、語も消さず、対話も閉じない", () => {
    render(<StudyPositionsManagerModal />);
    type("角");

    key(searchInput(), "Escape", { keyCode: 229 });

    expect(searchInput().value).toBe("角");
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("検索の消すボタンは語を消し、欄へ焦点を戻す", () => {
    render(<StudyPositionsManagerModal />);
    type("角");

    fireEvent.click(screen.getByRole("button", { name: "語を削除" }));
    expect(searchInput().value).toBe("");
    expect(document.activeElement).toBe(searchInput());
  });

  test("1件も無ければ、保存の方法と、作業画面に戻るボタンを出す", () => {
    positions = [];
    render(<StudyPositionsManagerModal />);

    expect(screen.getByRole("heading", { name: "課題局面がまだありません" })).toBeTruthy();
    expect(screen.queryByText("条件に合う課題局面はありません")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "作業画面に戻る" })[1]);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("読み込みが終わるまでは、0件と書かない", () => {
    positions = [];
    isLoaded = false;
    render(<StudyPositionsManagerModal />);

    expect(screen.getByText("課題局面を読み込んでいます")).toBeTruthy();
    expect(screen.queryByText("課題局面がまだありません")).toBeNull();
    expect(count()).toBe("");
  });

  test("読み込みに失敗したら、理由を出し、0件と書かない", () => {
    positions = [];
    isLoaded = false;
    error = "権限がありません";
    render(<StudyPositionsManagerModal />);

    expect(screen.getByRole("heading", { name: "課題局面を読み込めませんでした" })).toBeTruthy();
    expect(screen.getByText("権限がありません")).toBeTruthy();
    expect(screen.queryByText("課題局面を読み込んでいます")).toBeNull();
    expect(screen.queryByText("課題局面がまだありません")).toBeNull();
    expect(count()).toBe("");
  });

  test("読み込んだ後の書き込みの失敗では、読み込みの失敗を出さない", () => {
    error = "書き込めません";
    render(<StudyPositionsManagerModal />);

    expect(screen.queryByText("課題局面を読み込めませんでした")).toBeNull();
    expect(selectedLabel()).toBe("角換わり");
  });

  test("絞り込みで0件なら、条件をクリアで状態、本文、タグを全部外す", () => {
    render(<StudyPositionsManagerModal />);
    pick("タグ", /^急所/);
    key(document.activeElement!, "Escape");
    pick("状態", /^研究中/);
    type("存在しない");
    expect(screen.getByText("条件に合う課題局面はありません")).toBeTruthy();
    expect(document.querySelector(".sp-detail")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "条件をクリア" }));
    expect(document.activeElement).toBe(root());
    expect(rowLabels()).toEqual(["角換わり", "四間飛車", "矢倉"]);
    expect(searchInput().value).toBe("");
  });

  test("行は状態、更新日、手数を出し、タグは2つまでと残りの数を出す", () => {
    positions = [{ ...KAKU, sfen: AFTER_76, tags: ["a", "b", "c", "d"] }];
    render(<StudyPositionsManagerModal />);

    const row = within(list()).getByRole("option");
    expect(row.querySelector(".sp-list-item__state")?.textContent).toBe("研究中");
    expect(row.querySelector(".sp-list-item__facts")?.textContent).toMatch(/^01-0\d2手目a、b \+2$/);
  });

  test("閉じたら絞り込みを捨てる", () => {
    const { rerender } = render(<StudyPositionsManagerModal />);
    type("角");

    params.modal = undefined;
    rerender(<StudyPositionsManagerModal />);
    params.modal = "study-positions";
    rerender(<StudyPositionsManagerModal />);

    expect(searchInput().value).toBe("");
    expect(rowLabels()).toEqual(["角換わり", "四間飛車", "矢倉"]);
  });

  test("閉じている間に課題局面が増えても、開いたときは先頭を選ぶ", () => {
    const { rerender } = render(<StudyPositionsManagerModal />);
    params.modal = undefined;
    rerender(<StudyPositionsManagerModal />);

    positions = [
      position({ id: "new", sfen: AFTER_34, label: "新しい", updatedAt: "2026-02-01T00:00:00Z" }),
      ...positions,
    ];
    params.modal = "study-positions";
    rerender(<StudyPositionsManagerModal />);

    expect(rowLabels()[0]).toBe("新しい");
    expect(selectedLabel()).toBe("新しい");
  });

  test("詳細のボタンにフォーカスがあるまま選択を動かしても、フォーカスを残す", () => {
    render(<StudyPositionsManagerModal />);
    const edit = screen.getByRole("button", { name: "編集" });
    edit.focus();

    fireEvent.keyDown(edit, { key: "ArrowDown" });

    expect(selectedLabel()).toBe("四間飛車");
    expect(document.activeElement).toBe(edit);
  });

  test("子の対話を開いている間（戻り先が一覧）は絞り込みと選択を残す", () => {
    const { rerender } = render(<StudyPositionsManagerModal />);
    type("急所");
    key(root(), "j");

    params.modal = "study-position-save";
    params.returnTo = "study-positions";
    rerender(<StudyPositionsManagerModal />);
    expect(document.querySelector(".sp-manager")).toBeNull();
    params.modal = "study-positions";
    params.returnTo = undefined;
    rerender(<StudyPositionsManagerModal />);

    expect(searchInput().value).toBe("急所");
    expect(selectedLabel()).toBe("矢倉");
  });

  test("削除は確認してから、選んだ局面を消す", async () => {
    deletePosition.mockResolvedValue(undefined);
    render(<StudyPositionsManagerModal />);
    fireEvent.click(within(list()).getByText("矢倉"));

    fireEvent.click(screen.getByRole("button", { name: "削除" }));
    expect(screen.getByText("「矢倉」を削除しますか？")).toBeTruthy();
    expect(deletePosition).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(confirmButton());
    });
    expect(deletePosition).toHaveBeenCalledWith("yagura");
  });

  test("詳細の「編集」の説明に、操作のキーを出す（AC-K35）", () => {
    render(<StudyPositionsManagerModal />);

    expect(screen.getByRole("button", { name: "編集" }).title).toBe("編集（E）");
  });

  test("局面として読めない SFEN の行には、手数を出さない", () => {
    positions = [{ ...KAKU, sfen: "読めない" }];
    render(<StudyPositionsManagerModal />);

    expect(within(list()).getByRole("option").querySelector(".sp-list-item__tesuu")).toBeNull();
  });

  test("タグが2つ以下の行には、残りの数を出さない", () => {
    render(<StudyPositionsManagerModal />);

    expect(
      [...document.querySelectorAll(".sp-list-item__tags")].map((tags) => tags.textContent),
    ).toEqual(["角換わり、急所", "振り飛車", "矢倉、急所"]);
  });

  test("検索の欄で修飾キーを足した Escape では、語を消さない", () => {
    render(<StudyPositionsManagerModal />);
    type("角");

    key(searchInput(), "Escape", { shiftKey: true });

    expect(searchInput().value).toBe("角");
  });

  test("削除を始めると次の行を選び、終わったら確認を閉じる", async () => {
    deletePosition.mockResolvedValue(undefined);
    render(<StudyPositionsManagerModal />);
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    await act(async () => {
      fireEvent.click(confirmButton());
    });

    expect(screen.queryByRole("dialog", { name: /削除しますか/ })).toBeNull();
    expect(selectedLabel()).toBe("四間飛車");
  });

  test("最後の行を削除すると、前の行を選ぶ", async () => {
    deletePosition.mockResolvedValue(undefined);
    render(<StudyPositionsManagerModal />);
    fireEvent.click(within(list()).getByText("矢倉"));
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    await act(async () => {
      fireEvent.click(confirmButton());
    });

    expect(selectedLabel()).toBe("四間飛車");
  });

  test("削除に失敗したら、確認の中に理由を出し、削除する局面を選んだままにする", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    deletePosition.mockRejectedValue("書き込めません");
    render(<StudyPositionsManagerModal />);
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    await act(async () => {
      fireEvent.click(confirmButton());
    });

    expect(screen.getByRole("alert").textContent).toContain("書き込めません");
    expect(selectedLabel()).toBe("角換わり");
  });

  describe("詳細の中の編集", () => {
    const titleInput = () => screen.getByLabelText<HTMLInputElement>("タイトル");
    const openEdit = () => {
      render(<StudyPositionsManagerModal />);
      key(root(), "e");
    };

    test("e で入力欄を出し、タイトルにフォーカスを入れる。操作のボタンと一覧は操作できない", () => {
      openEdit();

      expect(document.activeElement).toBe(titleInput());
      expect(titleInput().value).toBe("角換わり");
      expect(screen.queryByRole("button", { name: "編集" })).toBeNull();
      expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
      expect(document.querySelector(".sp-manager__left")?.hasAttribute("inert")).toBe(true);
    });

    test("保存すると、入力欄を閉じて、同じ局面を選んだままにする", async () => {
      updatePosition.mockResolvedValue(KAKU);
      openEdit();
      fireEvent.change(titleInput(), { target: { value: "新しい題" } });

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "保存" }));
      });

      expect(updatePosition).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: "kaku", label: "新しい題" }),
      );
      expect(screen.queryByLabelText("タイトル")).toBeNull();
      expect(selectedLabel()).toBe("角換わり");
      expect(document.activeElement).toBe(root());
    });

    test("失敗したら、入力を残して、入力欄の上に理由を出す", async () => {
      updatePosition.mockRejectedValue("書き込めません");
      openEdit();
      fireEvent.change(titleInput(), { target: { value: "新しい題" } });

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "保存" }));
      });

      expect(screen.getByRole("alert").textContent).toBe(
        "保存できませんでした。入力した内容は残っています。\n書き込めません",
      );
      expect(titleInput().value).toBe("新しい題");
    });

    test("Escape は編集だけを取り消し、次の Escape で閉じる", () => {
      openEdit();
      fireEvent.change(titleInput(), { target: { value: "新しい題" } });

      key(titleInput(), "Escape");
      expect(screen.queryByLabelText("タイトル")).toBeNull();
      expect(updatePosition).not.toHaveBeenCalled();
      expect(closeModal).not.toHaveBeenCalled();
      key(document.activeElement!, "Escape");
      expect(closeModal).toHaveBeenCalledTimes(1);
    });

    const backButton = () => screen.getByRole("button", { name: "作業画面に戻る" });

    test("変更がある間は、「作業画面に戻る」で確認してから閉じる", () => {
      openEdit();
      fireEvent.change(titleInput(), { target: { value: "新しい題" } });

      fireEvent.click(backButton());
      expect(closeModal).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "編集に戻る" }));
      expect(titleInput().value).toBe("新しい題");

      fireEvent.click(backButton());
      fireEvent.click(screen.getByRole("button", { name: "保存しないで続ける" }));
      expect(closeModal).toHaveBeenCalledTimes(1);
    });

    test("変更がなければ、「作業画面に戻る」で確認しないで閉じる", () => {
      openEdit();

      fireEvent.click(backButton());
      expect(closeModal).toHaveBeenCalledTimes(1);
    });

    test("保存中は閉じないで、失敗の理由を表示する", async () => {
      let fail: (reason: string) => void = () => {};
      updatePosition.mockReturnValue(new Promise((_, reject) => (fail = reject)));
      openEdit();
      fireEvent.change(titleInput(), { target: { value: "新しい題" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "保存" }));
      });

      key(root(), "Escape");
      fireEvent.click(backButton());
      expect(closeModal).not.toHaveBeenCalled();
      await act(async () => fail("書き込めません"));
      expect(screen.getByRole("alert").textContent).toContain("書き込めません");
      expect(titleInput().value).toBe("新しい題");
    });

    test("入力欄の外でも、編集の間は選択を動かさない", () => {
      openEdit();

      key(screen.getByRole("button", { name: "キャンセル" }), "ArrowDown");
      key(screen.getByRole("button", { name: "キャンセル" }), "j");
      expect(selectedLabel()).toBe("角換わり");
      expect(titleInput()).toBeTruthy();
    });
  });

  describe("選択した行までのスクロール", () => {
    const ROW_HEIGHT = 50;
    const LIST_HEIGHT = 200;
    const scrollTo = vi.fn();

    beforeEach(() => {
      positions = Array.from({ length: 20 }, (_, i) =>
        position({
          id: `p${i}`,
          sfen: HIRATE,
          label: `局面${i}`,
          updatedAt: `2026-01-${String(28 - i).padStart(2, "0")}T00:00:00Z`,
        }),
      );
      scrollTo.mockReset();
      const proto = HTMLElement.prototype;
      vi.spyOn(proto, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
        return [...(this.parentElement?.children ?? [])].indexOf(this) * ROW_HEIGHT;
      });
      vi.spyOn(proto, "offsetHeight", "get").mockReturnValue(ROW_HEIGHT);
      vi.spyOn(proto, "clientHeight", "get").mockReturnValue(LIST_HEIGHT);
      vi.spyOn(proto, "scrollTo").mockImplementation(scrollTo);
    });
    afterEach(() => vi.restoreAllMocks());

    const openAt = (scrollTop: number) => {
      render(<StudyPositionsManagerModal />);
      list().scrollTop = scrollTop;
      scrollTo.mockClear();
    };
    const selectRow = (index: number) =>
      fireEvent.click(within(list()).getAllByRole("option")[index]);

    test("端から離れた行を選んでも、動かさない", () => {
      openAt(0);
      selectRow(1);
      expect(scrollTo).not.toHaveBeenCalled();
    });

    test("下端の15%にかかる行を選ぶと、行の下端を75%の位置に置く", () => {
      openAt(0);
      selectRow(3);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 50, behavior: "smooth" });
    });

    test("上端の15%にかかる行を選ぶと、行の上端を25%の位置に置く。先頭より上には動かさない", () => {
      openAt(300);
      selectRow(6);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 250, behavior: "smooth" });
      selectRow(1);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "smooth" });
      selectRow(0);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "smooth" });
    });

    test("動きを減らす設定では、すぐに移す", () => {
      vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
      openAt(0);
      selectRow(3);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 50, behavior: "auto" });
    });
  });
});
