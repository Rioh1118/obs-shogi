// @vitest-environment happy-dom
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Modal from "@/shared/ui/Modal";
import Select from "@/shared/ui/Form/Select";

const FOLDERS = [
  { value: "/", label: "/" },
  { value: "/実戦", label: "/実戦" },
  { value: "/対局", label: "/対局" },
] as const;
type Folder = (typeof FOLDERS)[number]["value"];

beforeEach(() => {
  const root = document.createElement("div");
  root.id = "modal-root";
  document.body.append(root);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.getElementById("modal-root")?.remove();
});

function renderInModal() {
  const onChange = vi.fn<(value: Folder) => void>();
  const onClose = vi.fn();

  function Form() {
    const [value, setValue] = useState<Folder>("/");
    return (
      <Modal onClose={onClose} label="棋譜を作成">
        <p>保存先を選ぶ</p>
        <button type="button">戻る</button>
        <Select<Folder>
          label="保存先"
          id="dir"
          options={FOLDERS}
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
        <button type="button">作成</button>
      </Modal>
    );
  }

  render(<Form />);
  return { onChange, onClose };
}

const button = () => screen.getByRole("button", { name: "保存先" });
const openList = () => fireEvent.click(button());

const press = (el: Element) => {
  fireEvent.pointerDown(el);
  fireEvent.click(el);
};

test("選択肢を押すと値が変わって一覧が閉じ、モーダルは閉じない", () => {
  const { onChange, onClose } = renderInModal();
  openList();

  press(screen.getByRole("option", { name: "/対局" }));

  expect(onChange).toHaveBeenCalledWith("/対局");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(button().textContent).toBe("/対局");
  expect(onClose).not.toHaveBeenCalled();
});

test("一覧の外を押すと一覧だけが閉じ、値もモーダルも変わらない", () => {
  const { onChange, onClose } = renderInModal();
  openList();

  press(screen.getByText("保存先を選ぶ"));

  expect(screen.queryByRole("listbox")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test("開いている間は一覧の外のホイールを止め、一覧の中は止めない", () => {
  renderInModal();
  openList();

  const outside = fireEvent.wheel(screen.getByText("保存先を選ぶ"), { deltaY: 40 });
  const inside = fireEvent.wheel(screen.getByRole("option", { name: "/実戦" }), { deltaY: 40 });

  expect(outside).toBe(false);
  expect(inside).toBe(true);
});

test("閉じた後は、ホイールを止めない", () => {
  renderInModal();
  openList();
  press(screen.getByRole("option", { name: "/実戦" }));

  expect(fireEvent.wheel(screen.getByText("保存先を選ぶ"), { deltaY: 40 })).toBe(true);
});

const focusCard = () => screen.getByRole("dialog").focus();

test("選択肢を押して選ぶと、フォーカスは欄にある", () => {
  renderInModal();
  openList();
  focusCard();

  press(screen.getByRole("option", { name: "/対局" }));

  expect(document.activeElement).toBe(button());
});

test("一覧の中の選択肢でない所（上下の余白）を押しても、フォーカスは欄にある", () => {
  renderInModal();
  openList();
  focusCard();

  press(screen.getByRole("listbox"));

  expect(document.activeElement).toBe(button());
  expect(screen.getByRole("listbox")).toBeTruthy();
});

test("押して開くと、フォーカスは欄にある", () => {
  renderInModal();
  focusCard();

  openList();

  expect(document.activeElement).toBe(button());
});

test.each(["Tab", "Shift+Tab"])(
  "開いたまま %s を押すと一覧が閉じ、フォーカスの移動は止めない",
  (key) => {
    renderInModal();
    button().focus();
    openList();

    const notPrevented = fireEvent.keyDown(button(), { key: "Tab", shiftKey: key === "Shift+Tab" });

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(notPrevented).toBe(true);
  },
);

test("フォーカスが欄の外にあっても、開いたまま Tab を押すと一覧が閉じる", () => {
  renderInModal();
  openList();
  focusCard();

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab" });

  expect(screen.queryByRole("listbox")).toBeNull();
});

test("Tab 以外のキーでは一覧は閉じない", () => {
  renderInModal();
  button().focus();
  openList();

  fireEvent.keyDown(button(), { key: "ArrowDown" });

  expect(screen.getByRole("listbox")).toBeTruthy();
});

test("ウィンドウの大きさが変わると一覧が閉じる", () => {
  renderInModal();
  openList();

  fireEvent(window, new Event("resize"));

  expect(screen.queryByRole("listbox")).toBeNull();
});

test("一覧の幅は、開いた時点の欄の幅を下回らない", () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(240);
  renderInModal();

  openList();

  expect(screen.getByRole("listbox").style.minWidth).toBe("240px");
});

test("一覧を開いたまま Escape を押すと、モーダルが受け取る", () => {
  const { onClose } = renderInModal();
  openList();

  fireEvent.keyDown(button(), { key: "Escape" });

  expect(onClose).toHaveBeenCalledTimes(1);
});
