// @vitest-environment happy-dom
import { useRef, type CSSProperties } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useDropDownPlacement } from "@/shared/ui/popover/useDropDownPlacement";

const layout = { anchorTop: 100, menuHeight: 300 };
const styles: CSSProperties[] = [];
const onResize = vi.fn();

const ANCHOR_HEIGHT = 30;
const CLAMPED_HEIGHT = 40;

function rectOf(el: Element): Partial<DOMRect> {
  if (el.id === "dialog") return { top: 0, bottom: 200 };
  const top = layout.anchorTop;
  return { top, bottom: top + ANCHOR_HEIGHT, left: 50, right: 150, height: ANCHOR_HEIGHT };
}

function Field({ items = 1 }: { items?: number }) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { style } = useDropDownPlacement(anchorRef, menuRef, onResize);
  styles.push(style);
  return (
    <>
      <button type="button" ref={anchorRef}>
        欄
      </button>
      <div ref={menuRef} data-testid="menu" style={style}>
        <p>{items} 件</p>
      </div>
    </>
  );
}

const menu = () => screen.getByTestId("menu");
const placed = () => [menu().style.top, menu().style.left, menu().style.maxHeight];

beforeEach(() => {
  layout.anchorTop = 100;
  layout.menuHeight = 300;
  styles.length = 0;
  onResize.mockReset();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rectOf(this) as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(CLAMPED_HEIGHT);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(CLAMPED_HEIGHT);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    () => layout.menuHeight,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("測るまでは隠し、測ったら欄の下に出す", () => {
  render(<Field />);

  expect(styles[0].visibility).toBe("hidden");
  expect(placed()).toEqual(["136px", "50px", `${window.innerHeight - 8 - 136}px`]);
  expect(menu().style.visibility).toBe("");
});

test("モーダルの下端に入らなければ、制限する前の高さで判定して、広い方の上に出す", () => {
  render(
    <div id="dialog" style={{ position: "fixed" }}>
      <Field />
    </div>,
  );

  expect(placed()).toEqual(["8px", "50px", "86px"]);
});

test("中身が変わったら、位置を計算し直す", () => {
  layout.anchorTop = window.innerHeight - 100;
  layout.menuHeight = 20;
  const { rerender } = render(<Field items={1} />);
  expect(menu().style.top).toBe(`${layout.anchorTop + ANCHOR_HEIGHT + 6}px`);

  layout.menuHeight = 300;
  rerender(<Field items={9} />);

  expect(menu().style.top).toBe(`${layout.anchorTop - 6 - 300}px`);
});

test("外側がスクロールしたら欄に付いていき、一覧の中のスクロールでは動かない", () => {
  render(<Field />);
  layout.anchorTop = 60;

  fireEvent.scroll(menu());
  expect(menu().style.top).toBe("136px");

  fireEvent.scroll(document.body);
  expect(menu().style.top).toBe("96px");
});

test("大きさの変更は、マウントしている間だけ知らせる", () => {
  const { unmount } = render(<Field />);

  act(() => void window.dispatchEvent(new Event("resize")));
  expect(onResize).toHaveBeenCalledTimes(1);

  unmount();
  window.dispatchEvent(new Event("resize"));
  expect(onResize).toHaveBeenCalledTimes(1);
});
