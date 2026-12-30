// @vitest-environment happy-dom
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useIsTitleBarHeld } from "@/shared/lib/openModals";
import { HOLDS_WORKSPACE_SELECTOR } from "@/shared/ui/side-panel/focusInPanel";
import { SidePanel } from "@/shared/ui/side-panel/SidePanel";

afterEach(cleanup);

const onClose = vi.fn();

function Panel({ holds }: { holds?: boolean }) {
  const panelRef = useRef<HTMLElement>(null);
  return (
    <SidePanel
      title="局面検索"
      actions={<button type="button">閉じる</button>}
      holdsWorkspace={holds}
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

test.each([
  [undefined, false],
  [true, true],
])(
  "holdsWorkspace が %s のとき、タイトルバーを止めて、作業画面を止める印を付けるのは %s",
  (holds, isHeld) => {
    function TitleBarProbe() {
      return <output>{String(useIsTitleBarHeld())}</output>;
    }
    const { rerender } = render(
      <>
        <TitleBarProbe />
        <Panel holds={holds} />
      </>,
    );
    expect(screen.getByRole("status").textContent).toBe(String(isHeld));
    expect(document.querySelector(HOLDS_WORKSPACE_SELECTOR) === null).toBe(!isHeld);

    rerender(<TitleBarProbe />);
    expect(screen.getByRole("status").textContent).toBe("false");
    expect(document.querySelector(HOLDS_WORKSPACE_SELECTOR) === null).toBe(true);
  },
);
