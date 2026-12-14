// @vitest-environment happy-dom
import { createKifuView, type KifuView } from "@/entities/game";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import type { CursorPath } from "@/entities/kifu/model/cursor";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * 局面ナビ（`docs/spec/screens/position-navigation.md`）。
 *
 * 開いたときは盤の位置から始め、確定するまで盤を動かさない。
 * 確定で渡すのはプレビューが見ている位置で、戻った後の先の選択も含む。
 */

const closeModal = vi.fn();
const params: { modal?: string } = {};

vi.mock(
  "@/shared/lib/router/useURLParams",
  () =>
    ({
      useURLParams: () =>
        ({ params, closeModal }) as unknown as ReturnType<
          typeof import("@/shared/lib/router/useURLParams").useURLParams
        >,
    }) satisfies typeof import("@/shared/lib/router/useURLParams"),
);

const applyCursor = vi.fn();
let jkf: JKFData | null = null;

// provider と同じく、棋譜が替わったときだけ別の値にする。描くたびに作ると、開いた位置を作り直す effect が毎回走る
const kifuViews = new WeakMap<JKFData, KifuView>();
function kifuViewOf(kifu: JKFData | null): KifuView | null {
  if (!kifu) return null;
  const known = kifuViews.get(kifu);
  if (known) return known;
  const created = createKifuView(kifu);
  kifuViews.set(kifu, created);
  return created;
}
let cursor: CursorPath = { tesuu: 0, forkPointers: [] };

vi.mock("@/entities/game", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/game")>();
  return {
    ...actual,
    useGame: () =>
      ({
        state: { cursor },
        view: { kifu: kifuViewOf(jkf) },
        applyCursor,
      }) as unknown as ReturnType<typeof import("@/entities/game").useGame>,
  } satisfies typeof import("@/entities/game");
});

const { default: PositionNavigationModal } = await import("../PositionNavigationModal");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

/** 2手目に変化が2本ある棋譜。変化1は2手で終わり、変化2は1手で終わる */
const KIFU = `手合割：平手
   1 ７六歩(77)
   2 ３四歩(33)
   3 ２六歩(27)

変化：2手
   2 ８四歩(83)
   3 ６八銀(79)

変化：2手
   2 ４四歩(43)
`;

function load(text: string) {
  jkf = parseKifuContentToJKF(text, "kif");
}

beforeEach(() => {
  params.modal = "navigation";
  load(KIFU);
  cursor = { tesuu: 0, forkPointers: [] };
  closeModal.mockReset();
  applyCursor.mockReset();
  render(<KeybindingReceiver />);
});
afterEach(cleanup);

/** フォーカスのある所で押す。文字のキーは押した位置（`code`）も付ける。実機の keydown は必ず持つ */
function press(key: string) {
  const code = /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key;
  return fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
}

const rows = () => [...document.querySelectorAll(".branch-list__row")];
const rowLabels = () => rows().map((c) => c.querySelector(".branch-list__label")?.textContent);
const selectedRowLabel = () => {
  const selected = document.querySelectorAll(".branch-list__row--selected");
  expect(selected.length).toBeLessThanOrEqual(1);
  return selected[0]?.querySelector(".branch-list__label")?.textContent;
};
/** 題の右の、手数と選んでいる候補 */
const facts = () =>
  [...document.querySelectorAll(".modal-head__right span")].map((c) => c.textContent);

describe("PositionNavigationModal", () => {
  test("開いていなければ何も描かず、鍵も拾わない", () => {
    params.modal = undefined;
    render(<PositionNavigationModal />);

    expect(document.querySelector(".position-navigation-modal")).toBeNull();
    expect(press("Enter")).toBe(true);
    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("盤の位置から始め、次の手の候補を本譜、変化の順に出す", () => {
    cursor = { tesuu: 1, forkPointers: [] };
    render(<PositionNavigationModal />);

    expect(facts()).toEqual(["1手目", "選択:本譜"]);
    expect(rowLabels()).toEqual(["本譜", "変化1", "変化2"]);
    expect(rows().map((r) => r.querySelector(".branch-list__move")?.textContent)).toEqual([
      "☖３四歩",
      "☖８四歩",
      "☖４四歩",
    ]);
    expect(rows().map((r) => r.querySelector(".branch-list__tesuu")?.textContent)).toEqual([
      "2手目",
      "2手目",
      "2手目",
    ]);
    expect(selectedRowLabel()).toBe("本譜");
  });

  test("選んだ行を、見える所まで送る", () => {
    const scrolled: (string | null | undefined)[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this.querySelector(".branch-list__label")?.textContent);
    });
    cursor = { tesuu: 1, forkPointers: [] };
    render(<PositionNavigationModal />);

    press("j");
    expect(scrolled[scrolled.length - 1]).toBe("変化1");
    press("j");
    expect(scrolled[scrolled.length - 1]).toBe("変化2");
    vi.restoreAllMocks();
  });

  test("j / k と上下で候補を選び、端で止まる", () => {
    cursor = { tesuu: 1, forkPointers: [] };
    render(<PositionNavigationModal />);

    press("k");
    expect(selectedRowLabel()).toBe("本譜");
    press("j");
    expect(selectedRowLabel()).toBe("変化1");
    press("ArrowDown");
    press("ArrowDown");
    expect(selectedRowLabel()).toBe("変化2");
    expect(facts()).toEqual(["1手目", "選択:変化2"]);
    press("ArrowUp");
    expect(selectedRowLabel()).toBe("変化1");
  });

  test("行を押すとその候補を選ぶ", () => {
    cursor = { tesuu: 1, forkPointers: [] };
    render(<PositionNavigationModal />);

    fireEvent.click(rows()[2]);
    expect(selectedRowLabel()).toBe("変化2");
  });

  test("l で選んだ候補へ進み、選択を本譜に戻す。確定で盤へ渡して閉じる", () => {
    cursor = { tesuu: 1, forkPointers: [] };
    render(<PositionNavigationModal />);

    press("j");
    press("l");
    expect(facts()).toEqual(["2手目", "選択:本譜"]);
    // 変化1の次の手（3手目の６八銀）だけが候補に出る
    expect(rowLabels()).toEqual(["本譜"]);
    expect(applyCursor).not.toHaveBeenCalled();

    press("Enter");
    expect(applyCursor).toHaveBeenCalledWith({
      tesuu: 2,
      forkPointers: [{ te: 2, forkIndex: 0 }],
    });
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("h は1手戻り、先の選択を残したまま確定に渡す", () => {
    cursor = { tesuu: 1, forkPointers: [] };
    render(<PositionNavigationModal />);

    press("j");
    press("ArrowRight");
    press("ArrowLeft");
    expect(facts()).toEqual(["1手目", "選択:本譜"]);

    press("Enter");
    expect(applyCursor).toHaveBeenCalledWith({
      tesuu: 1,
      forkPointers: [{ te: 2, forkIndex: 0 }],
    });
  });

  test("開始局面より前へは戻らない", () => {
    render(<PositionNavigationModal />);

    press("h");
    expect(facts()).toEqual(["0手目", "選択:本譜"]);
    press("l");
    expect(facts()).toEqual(["1手目", "選択:本譜"]);
  });

  test("次の手が無い局面では案内を出し、l で動かない", () => {
    cursor = { tesuu: 3, forkPointers: [] };
    render(<PositionNavigationModal />);

    expect(screen.getByText("この局面には次の手がありません")).toBeTruthy();
    press("l");
    expect(facts()).toEqual(["3手目", "選択:—"]);
  });

  test("扱った鍵だけ既定の動作を止める", () => {
    render(<PositionNavigationModal />);

    expect(press("j")).toBe(false);
    expect(press("ArrowDown")).toBe(false);
    expect(press("x")).toBe(true);
    // カードの中の Tab は `Modal` の閉じ込めが受ける。この部品が止めないことは、カードの外で押して見る
    expect(fireEvent.keyDown(document.body, { key: "Tab" })).toBe(true);
    // 修飾キーを足したキーは、固定のキーとしてもレジストリの割り当てとしても受けない
    expect(fireEvent.keyDown(document.activeElement!, { key: "ArrowDown", altKey: true })).toBe(
      true,
    );
    expect(
      fireEvent.keyDown(document.activeElement!, { key: "j", code: "KeyJ", metaKey: true }),
    ).toBe(true);
  });

  test("盤上で辿れない位置では理由を出し、確定しない", () => {
    cursor = { tesuu: 2, forkPointers: [{ te: 2, forkIndex: -1 }] };
    render(<PositionNavigationModal />);

    expect(screen.getByText(/2\s*手目を盤上で再現できません/)).toBeTruthy();
    press("Enter");
    expect(applyCursor).not.toHaveBeenCalled();
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("棋譜が無ければ確定しない", () => {
    jkf = null;
    render(<PositionNavigationModal />);

    press("Enter");
    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("開き直すと、盤の位置から始め直す", () => {
    cursor = { tesuu: 1, forkPointers: [] };
    const { rerender } = render(<PositionNavigationModal />);
    press("l");
    press("l");
    expect(facts()[0]).toBe("3手目");

    params.modal = undefined;
    rerender(<PositionNavigationModal />);
    params.modal = "navigation";
    rerender(<PositionNavigationModal />);

    expect(facts()[0]).toBe("1手目");
  });
});

describe("下の行の案内（AC-K35）", () => {
  const hints = () =>
    [...document.querySelectorAll(".position-navigation-modal__shortcuts span")].map(
      (span) => span.textContent,
    );

  test("既定のキーから作り、外した側を出さない。対のどちらにも無ければ案内を出さない", () => {
    render(<PositionNavigationModal />);
    expect(hints()).toEqual([
      "[H/L] 手順移動/分岐移動",
      "[J/K] 分岐選択",
      "[Enter] 確定",
      "[Esc] キャンセル",
    ]);

    act(() => {
      adoptKeybindingsFile({
        stage: "read",
        version: 1,
        entries: [
          { command: "-positionNavigation.back", key: "h" },
          { command: "-positionNavigation.nextCandidate", key: "j" },
          { command: "-positionNavigation.previousCandidate", key: "k" },
        ],
      });
    });
    expect(hints()).toEqual(["[L] 分岐移動", "[Enter] 確定", "[Esc] キャンセル"]);
  });
});
