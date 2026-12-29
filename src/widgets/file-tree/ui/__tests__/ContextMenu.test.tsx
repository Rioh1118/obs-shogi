// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import ContextMenu from "@/widgets/file-tree/ui/ContextMenu";

afterEach(cleanup);

type Items = Parameters<typeof ContextMenu>[0]["items"];

function open(items: Items) {
  const onClose = vi.fn();
  render(
    <>
      <button type="button">外</button>
      <ContextMenu x={10} y={20} items={items} onClose={onClose} />
    </>,
  );
  return onClose;
}

function openFromRow(items: Items) {
  const onClose = vi.fn();
  const view = render(
    <div tabIndex={0} data-testid="row">
      行
    </div>,
  );
  const row = screen.getByTestId("row");
  row.focus();
  view.rerender(
    <>
      <div tabIndex={0} data-testid="row">
        行
      </div>
      <ContextMenu x={10} y={20} items={items} onClose={onClose} />
    </>,
  );
  return { onClose, row };
}

const three = () => [
  { label: "A", onClick: vi.fn() },
  { label: "B", onClick: vi.fn() },
  { label: "C", onClick: vi.fn() },
];

const focused = () => document.activeElement?.textContent;

describe("ContextMenu", () => {
  test("項目を押すとその項目を走らせてから閉じる", async () => {
    const order: string[] = [];
    const onClick = vi.fn(() => {
      order.push("click");
    });
    const onClose = open([{ label: "Rename", onClick }]);
    onClose.mockImplementation(() => order.push("close"));

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    });

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["click", "close"]);
  });

  test("押せない項目は走らせず、閉じもしない", async () => {
    const onClick = vi.fn();
    const onClose = open([{ label: "Delete", onClick, disabled: true }]);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    });

    expect(onClick).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("外を押すと閉じ、中を押しても閉じない", () => {
    const onClose = open([{ label: "Rename", onClick: vi.fn() }]);

    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "Rename" }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByRole("button", { name: "外" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("Escape で閉じる", () => {
    const onClose = open([{ label: "Rename", onClick: vi.fn() }]);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("危ない項目には印を付けて並べる", () => {
    open([
      { label: "Rename", onClick: vi.fn() },
      { label: "Delete", danger: true, onClick: vi.fn() },
    ]);

    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Rename",
      "Delete",
    ]);
    expect(screen.getByRole("menuitem", { name: "Delete" }).className).toContain(
      "context-menu__item--danger",
    );
  });
});

describe("閉じた後のフォーカス", () => {
  test("Escape で閉じると、開いた行へフォーカスを戻す", () => {
    const { onClose, row } = openFromRow(three());

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(row);
  });

  test("項目を選ぶと、項目を走らせる前に開いた行へフォーカスを戻す", async () => {
    let focusWhenRun: Element | null = null;
    const { onClose, row } = openFromRow([
      { label: "A", onClick: () => void (focusWhenRun = document.activeElement) },
    ]);

    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "A" }));
    });

    expect(focusWhenRun).toBe(row);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

test("外を押して閉じた場合は、開いた行へフォーカスを戻さない", () => {
  const { onClose, row } = openFromRow(three());

  fireEvent.pointerDown(document.body);

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(document.activeElement).not.toBe(row);
});

describe("キーで項目を移る", () => {
  test("開くと最初の項目にフォーカスを置く", () => {
    open(three());

    expect(focused()).toBe("A");
  });

  test("↓↑ で項目を移り、端では反対の端へ回る", () => {
    open(three());
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

    press("ArrowDown");
    expect(focused()).toBe("B");
    press("ArrowUp");
    press("ArrowUp");
    expect(focused()).toBe("C");
    press("ArrowDown");
    expect(focused()).toBe("A");
  });

  test("Home と End で端へ移る", () => {
    open(three());

    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(focused()).toBe("C");
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(focused()).toBe("A");
  });

  test("押せない項目には止まらない", () => {
    open([
      { label: "A", onClick: vi.fn(), disabled: true },
      { label: "B", onClick: vi.fn() },
      { label: "C", onClick: vi.fn(), disabled: true },
      { label: "D", onClick: vi.fn() },
    ]);

    expect(focused()).toBe("B");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(focused()).toBe("D");
  });

  test.each(["ctrlKey", "altKey", "metaKey"])("%s を足した Tab では閉じない", (mod) => {
    const { onClose } = openFromRow(three());

    fireEvent.keyDown(document.activeElement!, { key: "Tab", [mod]: true });

    expect(onClose).not.toHaveBeenCalled();
  });

  test("Tab で閉じ、開いた行へフォーカスを戻す", () => {
    const { onClose, row } = openFromRow(three());

    fireEvent.keyDown(document.activeElement!, { key: "Tab" });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(row);
  });
});
