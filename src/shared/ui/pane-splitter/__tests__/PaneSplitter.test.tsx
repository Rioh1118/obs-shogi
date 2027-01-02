// @vitest-environment happy-dom
import { createRef } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PaneSplitter } from "@/shared/ui/pane-splitter/PaneSplitter";

afterEach(cleanup);

function mount(edge: "right" | "top" | "bottom", { width = 200, height = 300 } = {}) {
  const onResize = vi.fn();
  const onReset = vi.fn();
  const paneRef = createRef<HTMLElement>();
  render(
    <>
      <section ref={paneRef} />
      <PaneSplitter
        edge={edge}
        label="ペインの大きさ"
        paneRef={paneRef}
        onResize={onResize}
        onReset={onReset}
        className=""
      />
    </>,
  );
  vi.spyOn(paneRef.current!, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, width, height),
  );
  return { splitter: screen.getByRole("separator", { name: "ペインの大きさ" }), onResize, onReset };
}

describe("ドラッグ", () => {
  test("右の辺は、押した位置から右へ動いた分だけ広げる", () => {
    const { splitter, onResize } = mount("right", { width: 200 });

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 150 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 70 });

    expect(onResize.mock.calls).toEqual([[250], [170]]);
  });

  test("上の辺は、上へ動いた分だけ高くする", () => {
    const { splitter, onResize } = mount("top", { height: 300 });

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientY: 500 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientY: 440 });

    expect(onResize).toHaveBeenLastCalledWith(360);
  });

  test("下の辺は、下へ動いた分だけ高くする", () => {
    const { splitter, onResize } = mount("bottom", { height: 300 });

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientY: 500 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientY: 560 });

    expect(onResize).toHaveBeenLastCalledWith(360);
  });

  test("押すとフォーカスを受け取るが、隣のペインの文字の選択とスクロールを開始しない", () => {
    const { splitter } = mount("right");

    const passed = fireEvent.mouseDown(splitter, { button: 0 });

    expect(passed).toBe(false);
    expect(document.activeElement).toBe(splitter);
  });

  test("押してフォーカスした間はリングを表示しないで、キーを押すと表示する", () => {
    const { splitter } = mount("right");

    fireEvent.mouseDown(splitter, { button: 0 });
    expect(splitter.dataset.pointerFocused).toBe("true");

    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    expect(splitter.dataset.pointerFocused).toBeUndefined();
  });

  test("離したら、描かれている大きさに揃える。最大を越えて引いた分を残さない", () => {
    const { splitter, onResize } = mount("right", { width: 200 });

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 900 });
    fireEvent.pointerUp(splitter, { pointerId: 1, clientX: 900 });

    expect(onResize).toHaveBeenLastCalledWith(200);
  });

  test("離した後の移動では変えない", () => {
    const { splitter, onResize } = mount("right");

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(splitter, { pointerId: 1, clientX: 100 });
    onResize.mockClear();
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 150 });

    expect(onResize).not.toHaveBeenCalled();
  });

  test("押して離しただけでは値を置かない。大きさをウィンドウの式から外さない", () => {
    const { splitter, onResize } = mount("right");

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(splitter, { pointerId: 1, clientX: 100 });

    expect(onResize).not.toHaveBeenCalled();
  });

  test("ポインタの捕まえが外れたら、ドラッグを終える", () => {
    const { splitter, onResize } = mount("right");

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.lostPointerCapture(splitter, { pointerId: 1 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 150 });

    expect(onResize).not.toHaveBeenCalled();
    expect(splitter.dataset.dragging).toBeUndefined();
  });

  test("主ボタン以外で押しても動かさない", () => {
    const { splitter, onResize } = mount("right");

    fireEvent.pointerDown(splitter, { button: 2, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 150 });

    expect(onResize).not.toHaveBeenCalled();
  });

  test("ドラッグの間だけ、線を見せる印が付く", () => {
    const { splitter } = mount("right");

    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100 });
    expect(splitter.dataset.dragging).toBe("true");

    fireEvent.pointerUp(splitter, { pointerId: 1, clientX: 100 });
    expect(splitter.dataset.dragging).toBeUndefined();
  });
});

test("ダブルクリックで既定に戻す", () => {
  const { splitter, onReset } = mount("right");

  fireEvent.doubleClick(splitter);

  expect(onReset).toHaveBeenCalledTimes(1);
});

describe("矢印キー", () => {
  test.each([
    ["right", "ArrowRight", 216],
    ["right", "ArrowLeft", 184],
    ["top", "ArrowUp", 316],
    ["top", "ArrowDown", 284],
    ["bottom", "ArrowDown", 316],
    ["bottom", "ArrowUp", 284],
  ] as const)("%s の辺で %s は %i にする", (edge, key, expected) => {
    const { splitter, onResize } = mount(edge, { width: 200, height: 300 });

    const passed = fireEvent.keyDown(splitter, { key });

    expect(onResize).toHaveBeenCalledWith(expected);
    expect(passed).toBe(false);
  });

  test.each([
    ["right", "ArrowUp", {}],
    ["top", "ArrowLeft", {}],
    ["right", "ArrowLeft", { altKey: true }],
    ["right", "ArrowRight", { metaKey: true }],
    ["top", "ArrowUp", { shiftKey: true }],
    ["top", "ArrowDown", { ctrlKey: true }],
  ] as const)("%s の辺で %s %o は何もせず、作業画面の割り当てへ渡す", (edge, key, modifiers) => {
    const { splitter, onResize } = mount(edge);

    const passed = fireEvent.keyDown(splitter, { key, ...modifiers });

    expect(onResize).not.toHaveBeenCalled();
    expect(passed).toBe(true);
  });

  test("最大を越えて押した分は残さず、見えている大きさに置き直す", () => {
    const { splitter, onResize } = mount("right", { width: 200 });

    fireEvent.keyDown(splitter, { key: "ArrowRight" });

    expect(onResize.mock.calls).toEqual([[216], [200]]);
  });
});
