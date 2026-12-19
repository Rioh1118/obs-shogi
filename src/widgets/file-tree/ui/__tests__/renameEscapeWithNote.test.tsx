// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import FloatingNote from "@/shared/ui/floating-note/FloatingNote";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";

/**
 * 付箋を開いたまま、ツリーで名前を打っている間に Esc を押すと、名前の変更だけが取り消され、
 * 付箋は開いたまま残る（`docs/spec/features/keybindings.md` の AC-K68）。
 *
 * 名前の欄は Esc を `preventDefault()` するだけで、伝播は止めない。付箋は `document` で聞き、
 * `defaultPrevented` を見て降りる。どちらかが崩れると、1回の Esc で2つが閉じる。
 */

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

test("ツリーの名前の欄の Esc では、付箋は閉じない", async () => {
  const anchor = document.createElement("button");
  document.body.append(anchor);
  const closeNote = vi.fn();
  const cancelRename = vi.fn();

  render(
    <>
      <InlineNameEditor
        initialName="a.kif"
        selectMode="file"
        onCommit={vi.fn()}
        onCancel={cancelRename}
        onUnshowable={vi.fn()}
      />
      <FloatingNote open anchorEl={anchor} onClose={closeNote} title="コメント">
        本文
      </FloatingNote>
    </>,
  );
  expect(screen.getByRole("dialog")).toBeTruthy();

  await act(async () => {
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
  });

  expect(cancelRename).toHaveBeenCalledTimes(1);
  expect(closeNote).not.toHaveBeenCalled();

  // 欄の外の Esc では、付箋が閉じる
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(closeNote).toHaveBeenCalledTimes(1);
});

// 変換を取り消す Esc は、名前の欄が受けずに上げる（日本語入力のもの）。付箋もそれを受けない。
// keyCode 229 は、`compositionend` の後に `isComposing` が偽のまま届く形（`web-standards.md` の W5-14）
test.each([
  ["isComposing", { isComposing: true }],
  ["keyCode 229", { keyCode: 229 }],
])("名前の欄で変換を取り消す Esc（%s）では、名前の変更も付箋も閉じない", async (_, init) => {
  const anchor = document.createElement("button");
  document.body.append(anchor);
  const closeNote = vi.fn();
  const cancelRename = vi.fn();

  render(
    <>
      <InlineNameEditor
        initialName="a.kif"
        selectMode="file"
        onCommit={vi.fn()}
        onCancel={cancelRename}
        onUnshowable={vi.fn()}
      />
      <FloatingNote open anchorEl={anchor} onClose={closeNote} title="コメント">
        本文
      </FloatingNote>
    </>,
  );

  await act(async () => {
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape", ...init });
  });

  expect(cancelRename).not.toHaveBeenCalled();
  expect(closeNote).not.toHaveBeenCalled();
});
