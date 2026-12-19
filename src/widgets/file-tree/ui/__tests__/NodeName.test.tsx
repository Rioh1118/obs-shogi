// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";

import NodeName from "@/widgets/file-tree/ui/NodeName";
import NameTooltip from "@/widgets/file-tree/ui/NameTooltip";
import { NAME_TOOLTIP_HIDE_DELAY_MS } from "@/widgets/file-tree/ui/nameTooltipControl";

/**
 * ツリーの行の名前。入りきらないときに省くのは拡張子の手前で、全文は吹き出しで読める。
 * 吹き出しは WCAG 1.4.13 の3つ（Escape で消せる・上に載せても消えない・外れるまで残る）と、
 * 行のフォーカスでも出ることを固定する。
 *
 * happy-dom は寸法が0なので、入りきらないことは `scrollWidth` を差し替えて作る。
 * `popover` の開閉も無いので、吹き出しの要素に差し込んで、開閉の順を `shown` に積む。
 */

const tooltip = () => document.getElementById("filetree-tooltip")!;
const parts = (container: HTMLElement) => ({
  stem: container.querySelector(".node-name__stem")?.textContent,
  ext: container.querySelector(".node-name__ext")?.textContent,
});

let shown: string[] = [];

/** 吹き出しと、Tab で止まる行の中の名前を描く */
function mount(name: ReactNode) {
  shown = [];
  const view = render(
    <>
      <div tabIndex={0} data-testid="row">
        {name}
      </div>
      <NameTooltip />
    </>,
  );
  const pop = tooltip();
  Object.assign(pop, {
    showPopover: () => void shown.push(pop.textContent ?? ""),
    hidePopover: () => void shown.push("閉じた"),
  });
  return view;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 行に来たフォーカスが、キーで来たもの（`:focus-visible`）か */
function focusVisible(visible: boolean) {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, sel: string) {
    return sel === ":focus-visible" ? visible : matches.call(this, sel);
  });
}

/** 拡張子の手前が、入る幅を超えている */
function overflow() {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
}

describe("拡張子", () => {
  test("ファイルは、拡張子を別の箱に入れて省かない", () => {
    const { container } = mount(<NodeName name="角換わり.kif" isFile />);

    expect(parts(container)).toEqual({ stem: "角換わり", ext: ".kif" });
  });

  test("区切りが2つあれば、最後から先が拡張子", () => {
    const { container } = mount(<NodeName name="第1局.2026.csa" isFile />);

    expect(parts(container)).toEqual({ stem: "第1局.2026", ext: ".csa" });
  });

  test.each([
    ["拡張子が無い", "メモ", true],
    ["先頭が `.`", ".gitkeep", true],
    ["フォルダ", "2026.11", false],
  ])("%s なら、分けない", (_, name, isFile) => {
    const { container } = mount(<NodeName name={name} isFile={isFile} />);

    expect(parts(container)).toEqual({ stem: name, ext: undefined });
  });
});

describe("吹き出し", () => {
  const enter = (container: HTMLElement) =>
    fireEvent.pointerEnter(container.querySelector(".node-name")!);

  test("入りきらない名前を指すと、全文を出す", () => {
    overflow();
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(container);

    expect(shown).toEqual(["長い名前の棋譜.kif"]);
  });

  test("入っていれば出さない", () => {
    const { container } = mount(<NodeName name="短い.kif" isFile />);

    enter(container);

    expect(shown).toEqual([]);
  });

  test("掴んで動かしている間は出さない", () => {
    overflow();
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile isDragging />);

    enter(container);

    expect(shown).toEqual([]);
  });

  test("外れても、すぐには閉じない。待つ間に吹き出しへ移らなければ閉じる", () => {
    vi.useFakeTimers();
    overflow();
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(container);
    fireEvent.pointerLeave(container.querySelector(".node-name")!);
    vi.advanceTimersByTime(NAME_TOOLTIP_HIDE_DELAY_MS - 1);
    expect(shown).toEqual(["長い名前の棋譜.kif"]);

    vi.advanceTimersByTime(1);
    expect(shown).toEqual(["長い名前の棋譜.kif", "閉じた"]);
  });

  test("吹き出しの上にポインタがある間は閉じず、外れると閉じる", () => {
    vi.useFakeTimers();
    overflow();
    // 名前は y 0〜20、吹き出しは y 26〜60
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const [top, bottom] = this.id === "filetree-tooltip" ? [26, 60] : [0, 20];
      return { left: 0, right: 200, top, bottom, height: bottom - top } as DOMRect;
    });
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);
    const moveTo = (y: number) => fireEvent.pointerMove(document, { clientX: 10, clientY: y });

    enter(container);
    fireEvent.pointerLeave(container.querySelector(".node-name")!);
    moveTo(23); // 隙間
    moveTo(40); // 吹き出しの上
    vi.advanceTimersByTime(NAME_TOOLTIP_HIDE_DELAY_MS * 10);
    expect(shown).toEqual(["長い名前の棋譜.kif"]);

    moveTo(100);
    vi.advanceTimersByTime(NAME_TOOLTIP_HIDE_DELAY_MS);
    expect(shown).toEqual(["長い名前の棋譜.kif", "閉じた"]);
  });

  /** 拡張子の手前は x 0〜100、拡張子は x 100〜130（名前の全体は 0〜130）、y 0〜20。吹き出しは y 26〜60 */
  function layout() {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const [left, right, top, bottom] =
        this.id === "filetree-tooltip"
          ? [0, 200, 26, 60]
          : this.classList.contains("node-name__stem")
            ? [0, 100, 0, 20]
            : this.classList.contains("node-name__ext")
              ? [100, 130, 0, 20]
              : [0, 130, 0, 20];
      return { left, right, top, bottom, height: bottom - top } as DOMRect;
    });
  }

  test("拡張子の上でポインタを動かしても閉じない", () => {
    vi.useFakeTimers();
    overflow();
    layout();
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(container);
    fireEvent.pointerMove(document, { clientX: 115, clientY: 10 });
    vi.advanceTimersByTime(NAME_TOOLTIP_HIDE_DELAY_MS * 10);

    expect(shown).toEqual(["長い名前の棋譜.kif"]);
  });

  test("吹き出しの上で、重なった別の名前に入っても替えない。吹き出しの外で入れば替える", () => {
    overflow();
    layout();
    const view = mount(<NodeName name="長い名前の棋譜.kif" isFile />);
    const other = render(<NodeName name="下の行の長い名前.kif" isFile />);
    const otherName = other.container.querySelector(".node-name")!;

    enter(view.container);
    fireEvent.pointerEnter(otherName, { clientX: 10, clientY: 40 });
    expect(shown).toEqual(["長い名前の棋譜.kif"]);

    fireEvent.pointerEnter(otherName, { clientX: 10, clientY: 100 });
    expect(shown).toEqual(["長い名前の棋譜.kif", "下の行の長い名前.kif"]);
  });

  test("吹き出しの上からウィンドウの外へ出ると、待ってから閉じる", () => {
    vi.useFakeTimers();
    overflow();
    layout();
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(container);
    fireEvent.pointerLeave(container.querySelector(".node-name")!);
    fireEvent.pointerMove(document, { clientX: 10, clientY: 40 });
    fireEvent.pointerOut(document.body, { relatedTarget: null });
    vi.advanceTimersByTime(NAME_TOOLTIP_HIDE_DELAY_MS);

    expect(shown).toEqual(["長い名前の棋譜.kif", "閉じた"]);
  });

  test("Escape で閉じる", () => {
    overflow();
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(container);
    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(shown).toEqual(["長い名前の棋譜.kif", "閉じた"]);
  });

  test("行にキーでフォーカスすると出し、外れると閉じる", () => {
    overflow();
    focusVisible(true);
    const { getByTestId } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    fireEvent.focus(getByTestId("row"));
    expect(shown).toEqual(["長い名前の棋譜.kif"]);

    fireEvent.blur(getByTestId("row"));
    expect(shown).toEqual(["長い名前の棋譜.kif", "閉じた"]);
  });

  test("行にフォーカスしても、入っている名前なら出さない", () => {
    focusVisible(true);
    const { getByTestId } = mount(<NodeName name="短い.kif" isFile />);

    fireEvent.focus(getByTestId("row"));

    expect(shown).toEqual([]);
  });

  test("押して入ったフォーカス（`:focus-visible` でない）では出さない", () => {
    overflow();
    focusVisible(false);
    const { getByTestId } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    fireEvent.focus(getByTestId("row"));

    expect(shown).toEqual([]);
  });

  test("フォーカスで出したものは、ほかの名前から外れたポインタでは閉じない", () => {
    vi.useFakeTimers();
    overflow();
    focusVisible(true);
    const view = mount(<NodeName name="長い名前の棋譜.kif" isFile />);
    const other = render(<NodeName name="別の名前.kif" isFile />);

    fireEvent.focus(view.getByTestId("row"));
    fireEvent.pointerLeave(other.container.querySelector(".node-name")!);
    vi.advanceTimersByTime(NAME_TOOLTIP_HIDE_DELAY_MS * 10);

    expect(shown).toEqual(["長い名前の棋譜.kif"]);
  });

  test("出したまま名前が消えると、吹き出しも閉じる", () => {
    overflow();
    const view = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(view.container);
    view.rerender(
      <>
        <div tabIndex={0} data-testid="row" />
        <NameTooltip />
      </>,
    );

    expect(shown).toEqual(["長い名前の棋譜.kif", "閉じた"]);
  });

  test("下端の行では、行に重ねず上に出す", () => {
    overflow();
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    const rowTop = window.innerHeight - 20;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 10,
      right: 110,
      top: rowTop,
      bottom: window.innerHeight,
      height: 20,
    } as DOMRect);
    const { container } = mount(<NodeName name="長い名前の棋譜.kif" isFile />);

    enter(container);

    expect(Number.parseFloat(tooltip().style.top) + 40).toBeLessThanOrEqual(rowTop);
  });
});
