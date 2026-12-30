// @vitest-environment happy-dom
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SidePanel } from "@/shared/ui/side-panel/SidePanel";

afterEach(cleanup);

const onClose = vi.fn();

function Panel() {
  const panelRef = useRef<HTMLElement>(null);
  return (
    <SidePanel
      title="局面検索"
      actions={<button type="button">閉じる</button>}
      onClose={onClose}
      panelRef={panelRef}
    >
      内容
    </SidePanel>
  );
}

function view(isOpen: boolean) {
  return (
    <>
      <button type="button">開く操作</button>
      <button type="button">盤</button>
      {isOpen && <Panel />}
    </>
  );
}

const button = (name: string) => screen.getByRole("button", { name });

test("開いた時点でパネルに、閉じた時点で開いた操作に、フォーカスを移動する", () => {
  const { rerender } = render(view(false));
  button("開く操作").focus();

  rerender(view(true));
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "局面検索" }));

  button("閉じる").focus();
  rerender(view(false));
  expect(document.activeElement).toBe(button("開く操作"));
});

test("パネルの外にフォーカスがある場合は、閉じてもフォーカスを移動しない", () => {
  const { rerender } = render(view(false));
  button("開く操作").focus();
  rerender(view(true));
  button("盤").focus();

  rerender(view(false));

  expect(document.activeElement).toBe(button("盤"));
});

test("パネルの外にフォーカスがある場合も、Escape で閉じる", () => {
  render(view(true));
  button("盤").focus();

  fireEvent.keyDown(button("盤"), { key: "Escape" });

  expect(onClose).toHaveBeenCalledOnce();
});
