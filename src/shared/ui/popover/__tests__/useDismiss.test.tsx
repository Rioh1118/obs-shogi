// @vitest-environment happy-dom
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useDismiss } from "@/shared/ui/popover/useDismiss";

const onEscape = vi.fn<(name: string) => void>();
const onPressOutside = vi.fn<(name: string) => void>();

function Menu({ name }: { name: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss({
    onEscape: () => onEscape(name),
    onPressOutside: () => onPressOutside(name),
    inside: () => [ref.current, document.getElementById("opener")],
  });
  return (
    <div ref={ref}>
      <button type="button">{name}の項目</button>
    </div>
  );
}

const page = (...names: string[]) => (
  <>
    <button type="button" id="opener">
      開く
    </button>
    <button type="button">外</button>
    {names.map((name) => (
      <Menu key={name} name={name} />
    ))}
  </>
);

beforeEach(() => {
  onEscape.mockReset();
  onPressOutside.mockReset();
});

afterEach(cleanup);

describe("Escape", () => {
  test("最も前面の要素だけが受け取り、閉じた後は、次の要素が受け取る", () => {
    const { rerender } = render(page("下", "上"));

    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    document.dispatchEvent(event);
    expect(onEscape.mock.calls).toEqual([["上"]]);
    expect(event.defaultPrevented).toBe(true);

    rerender(page("下"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onEscape.mock.calls).toEqual([["上"], ["下"]]);
  });

  test.each([
    ["修飾キーを付けた", { key: "Escape", shiftKey: true }],
    ["日本語入力の変換中の", { key: "Escape", isComposing: true }],
    ["変換を確定する", { key: "Escape", keyCode: 229 }],
    ["別の", { key: "Enter" }],
  ])("%sキーでは、通知しない", (_, init) => {
    render(page("メニュー"));
    fireEvent.keyDown(document, init);
    expect(onEscape).not.toHaveBeenCalled();
  });

  test("他のハンドラが処理したキーでは、通知しない", () => {
    render(page("メニュー"));
    const button = screen.getByText("外");
    button.addEventListener("keydown", (e) => e.preventDefault());
    fireEvent.keyDown(button, { key: "Escape" });
    expect(onEscape).not.toHaveBeenCalled();
  });
});

describe("外側の押下", () => {
  test("外側の要素を押した場合だけ、通知する", () => {
    render(page("メニュー"));

    fireEvent.pointerDown(screen.getByText("メニューの項目"));
    fireEvent.pointerDown(screen.getByText("開く"));
    expect(onPressOutside).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByText("外"));
    expect(onPressOutside.mock.calls).toEqual([["メニュー"]]);
  });

  test("アンマウントした後は、通知しない", () => {
    const { rerender } = render(page("メニュー"));
    rerender(page());
    fireEvent.pointerDown(screen.getByText("外"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onPressOutside).not.toHaveBeenCalled();
    expect(onEscape).not.toHaveBeenCalled();
  });
});

test("押した要素が伝播を停止しても、外側の押下を通知する", () => {
  render(page("メニュー"));
  const outside = screen.getByRole("button", { name: "外" });
  outside.addEventListener("pointerdown", (e) => e.stopPropagation());

  fireEvent.pointerDown(outside);

  expect(onPressOutside.mock.calls).toEqual([["メニュー"]]);
});
