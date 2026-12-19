// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  adoptKeybindingsFile,
  forgetKeybindingsFile,
} from "@/entities/keybinding/model/keybindingsStore";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";

import { useCommandHandlers } from "@/entities/keybinding/model/commandHandlers";
import { useKeybindingReceiver } from "@/entities/keybinding/model/useKeybindingReceiver";
import { isImeKey, isPressingKey } from "@/entities/keybinding/lib/refusal";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * `useKeybindingReceiver` が、どのキーをレジストリの割り当てとして受け、どれを受けないか。
 * 条件の番号は `docs/spec/features/keybindings.md` の「受けない条件」。
 */

const next = vi.fn();
const openFileSearch = vi.fn();
const nextHit = vi.fn();
const searchPosition = vi.fn();
const canRunNext = { value: true };

function Page({ modal = false }: { modal?: boolean }) {
  const root = useRef<HTMLElement>(null);
  useKeybindingReceiver();
  useCommandHandlers("workspace", {
    "kifu.next": { run: next, canRun: () => canRunNext.value },
    "fileSearch.open": { run: openFileSearch },
  });
  useCommandHandlers("positionSearch", { "positionSearch.nextHit": { run: nextHit } }, root);
  useCommandHandlers(
    "studyPositions",
    { "studyPositions.searchPosition": { run: searchPosition } },
    root,
  );
  return (
    <>
      <button type="button">外</button>
      <input aria-label="欄" />
      {modal && (
        <div role="dialog" aria-modal="true">
          <section ref={root} tabIndex={-1} aria-label="局面検索">
            <input aria-label="検索の欄" />
          </section>
        </div>
      )}
    </>
  );
}

/** 押して、既定の動作を止めたかを返す */
function press(target: Element, init: KeyboardEventInit) {
  return { prevented: !fireEvent.keyDown(target, init) };
}

const RIGHT = { key: "ArrowRight", code: "ArrowRight" };
const J = { key: "j", code: "KeyJ" };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  canRunNext.value = true;
});

describe("受けるとき", () => {
  test("合ったキーで操作をし、既定の動作を止める", () => {
    const view = render(<Page />);

    expect(press(view.getByText("外"), RIGHT)).toEqual({ prevented: true });
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("モーダルの操作は、そのモーダルの中にフォーカスがあるときだけ", () => {
    const view = render(<Page modal />);

    press(view.getByLabelText("局面検索"), J);
    expect(nextHit).toHaveBeenCalledTimes(1);

    press(view.getByText("外"), J);
    expect(nextHit).toHaveBeenCalledTimes(1);
  });

  test("モーダルが開いている間、作業画面の割り当ては効かない", () => {
    const view = render(<Page modal />);

    expect(press(view.getByLabelText("局面検索"), RIGHT)).toEqual({ prevented: false });
    expect(next).not.toHaveBeenCalled();
  });
});

describe("受けない条件", () => {
  test("1: 先に部品が受けた", () => {
    const view = render(<Page />);
    const button = view.getByText("外");
    button.addEventListener("keydown", (e) => e.preventDefault());

    press(button, RIGHT);
    expect(next).not.toHaveBeenCalled();
  });

  test("3: 日本語入力の変換中", () => {
    const view = render(<Page />);
    const button = view.getByText("外");

    press(button, { ...RIGHT, isComposing: true });
    press(button, { ...RIGHT, keyCode: 229 });
    fireEvent.compositionStart(button);
    press(button, RIGHT);
    expect(next).not.toHaveBeenCalled();

    fireEvent.compositionEnd(button);
    press(button, RIGHT);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("4: 修飾キーが割り当てと完全に一致しない", () => {
    const view = render(<Page />);

    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      expect(press(view.getByText("外"), { ...RIGHT, [modifier]: true })).toEqual({
        prevented: false,
      });
    }
    expect(next).not.toHaveBeenCalled();
  });

  test("5: 文字の欄の中で、修飾キーの無いキー", () => {
    const view = render(<Page modal />);

    expect(press(view.getByLabelText("欄"), RIGHT)).toEqual({ prevented: false });
    expect(press(view.getByLabelText("検索の欄"), J)).toEqual({ prevented: false });
    expect(next).not.toHaveBeenCalled();
    expect(nextHit).not.toHaveBeenCalled();
  });

  test("8: 押し続けの繰り返しは、繰り返してよい操作だけ受ける。ほかは呼ばずに止める", () => {
    const view = render(<Page modal />);

    const S = { key: "s", code: "KeyS" };
    press(view.getByLabelText("局面検索"), { ...J, repeat: true });
    expect(press(view.getByLabelText("局面検索"), { ...S, repeat: true })).toEqual({
      prevented: true,
    });
    expect(nextHit).toHaveBeenCalledTimes(1);
    expect(searchPosition).not.toHaveBeenCalled();

    press(view.getByLabelText("局面検索"), S);
    expect(searchPosition).toHaveBeenCalledTimes(1);
  });

  test("8 より先に5を見る。文字の欄の中の押し続けは、割り当てのある文字でも止めず、文字が繰り返される", () => {
    const view = render(<Page modal />);

    expect(
      press(view.getByLabelText("検索の欄"), { key: "s", code: "KeyS", repeat: true }),
    ).toEqual({
      prevented: false,
    });
    expect(searchPosition).not.toHaveBeenCalled();
  });

  test("できない状態の操作のキーは、受けず、既定の動作も止めない", () => {
    canRunNext.value = false;
    const view = render(<Page />);

    expect(press(view.getByText("外"), RIGHT)).toEqual({ prevented: false });
    expect(next).not.toHaveBeenCalled();
  });

  test("描かれなくなった部品の手は呼ばない", () => {
    const view = render(<Page />);
    view.unmount();

    expect(press(document.body, RIGHT)).toEqual({ prevented: false });
    expect(next).not.toHaveBeenCalled();
  });
});

describe("修飾キーの2回押し", () => {
  function doubleShift(target: Element, init: KeyboardEventInit = {}) {
    for (let press = 0; press < 2; press += 1) {
      act(() => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Shift", shiftKey: true, bubbles: true, ...init }),
        );
        target.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift", bubbles: true, ...init }));
      });
    }
  }

  test("作業画面で Shift を2回押すと、棋譜検索を開く", () => {
    const view = render(<Page />);

    doubleShift(view.getByText("外"));
    expect(openFileSearch).toHaveBeenCalledTimes(1);
  });

  test("文字の欄の中と、モーダルが開いているときは数えない", () => {
    const view = render(<Page modal />);

    doubleShift(view.getByLabelText("欄"));
    doubleShift(view.getByLabelText("局面検索"));
    expect(openFileSearch).not.toHaveBeenCalled();
  });
});

describe("キーを見る判定", () => {
  test("日本語入力のキーは、`key` か `code` で見分ける", () => {
    expect(isImeKey(new KeyboardEvent("keydown", { key: "Zenkaku", code: "Backquote" }))).toBe(
      true,
    );
    expect(isImeKey(new KeyboardEvent("keydown", { key: "a", code: "Lang1" }))).toBe(true);
    expect(isImeKey(new KeyboardEvent("keydown", { key: "`", code: "Backquote" }))).toBe(false);
  });

  test("6: 押すものの上の、修飾キーの無い Enter と Space", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const at = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", init);
      Object.defineProperty(event, "target", { value: button });
      return isPressingKey(event);
    };

    expect(at({ key: "Enter" })).toBe(true);
    expect(at({ key: " ", code: "Space" })).toBe(true);
    expect(at({ key: "Enter", metaKey: true })).toBe(false);
    button.remove();
  });
});
