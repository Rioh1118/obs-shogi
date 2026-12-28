// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { useCommandHandlers, useKeybindingReceiver } from "@/entities/keybinding";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const onCommit = vi.fn(async () => ({ ok: true as const }));
const onCancel = vi.fn();

function Page() {
  useKeybindingReceiver();
  useCommandHandlers("workspace", {
    "settings.open": { run: () => screen.getByRole("button", { name: "設定のモーダル" }).focus() },
  });
  return (
    <>
      <button type="button">設定のモーダル</button>
      <InlineNameEditor
        initialName="a.kif"
        onCommit={onCommit}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("名前の欄の中で Ctrl+, を押すと設定が開き、打っていた名前を確定する", async () => {
  render(<Page />);
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "b.kif" } });

  let prevented = false;
  await act(async () => {
    prevented = !fireEvent.keyDown(input, { key: ",", code: "Comma", ctrlKey: true });
  });

  expect(prevented).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "設定のモーダル" }));
  expect(onCommit).toHaveBeenCalledWith("b.kif");
  expect(onCancel).not.toHaveBeenCalled();
});
