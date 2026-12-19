// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { useCommandHandlers, useKeybindingReceiver } from "@/entities/keybinding";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * ツリーで名前を打っている間に ⌘, を押すと、設定が開き、打っていた名前は欄の外を押したときと同じに扱う（仕様の AC-K66）。
 *
 * 名前の欄が ⌘, を受けて止めると、設定が開かない。名前の欄は修飾キーの無い Enter と Esc だけを受ける。
 * 設定のモーダルはフォーカスを奪うので、名前の欄には blur が届き、外を押したときと同じに確定する。
 * テストの環境の `userAgent` は Linux と読まれるので、Ctrl+, で送る
 */

const onCommit = vi.fn(async () => ({ ok: true as const }));
const onCancel = vi.fn();

function Page() {
  useKeybindingReceiver();
  useCommandHandlers("workspace", {
    // 設定のモーダルが開いてフォーカスを取るのと同じ形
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
  // 欄は描いた次のフレームで自分にフォーカスを置く。打ち始めるのはその後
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
