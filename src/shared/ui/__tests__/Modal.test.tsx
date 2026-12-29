// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import Modal from "@/shared/ui/Modal";
import Button from "@/shared/ui/Button/Button";
import FloatingNote from "@/shared/ui/floating-note/FloatingNote";

beforeEach(() => {
  const root = document.createElement("div");
  root.id = "modal-root";
  document.body.append(root);
});

afterEach(() => {
  cleanup();
  document.getElementById("modal-root")?.remove();
});

describe("Modal のフォーカス", () => {
  test("隠れているタブの中の押せるものは、焦点の行き先に選ばない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <div hidden>
          <Button>隠れている</Button>
        </div>
        <Button>見えている</Button>
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "見えている" }));
  });

  test("端の折り返しも、隠れているものを端に数えない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <Button>先頭</Button>
        <Button>末尾</Button>
        <div hidden>
          <Button>隠れている</Button>
        </div>
      </Modal>,
    );

    const last = screen.getByRole("button", { name: "末尾" });
    act(() => last.focus());
    fireEvent.keyDown(last, { key: "Tab" });

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "先頭" }));
  });

  test("中身が行き先を名乗っていれば、開いたときのフォーカスはそこに入る", () => {
    render(
      <Modal onClose={vi.fn()} label="設定">
        <Button>先頭</Button>
        <Button data-initial-focus>いまのタブ</Button>
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "いまのタブ" }));
  });

  test("閉じるボタンがあっても、開いたときのフォーカスは中身に入る", () => {
    render(
      <Modal onClose={vi.fn()} label="設定" showCloseButton>
        <Button>中身の先頭</Button>
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "中身の先頭" }));
  });

  test("閉じたら開く前の要素へ焦点を返す", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();

    const { unmount } = render(
      <Modal onClose={vi.fn()} label="対話">
        <Button>閉じる</Button>
      </Modal>,
    );
    expect(document.activeElement).not.toBe(opener);

    unmount();

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  test("開いたら中の押せるものへ移す", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <Button>閉じる</Button>
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "閉じる" }));
  });

  test("フォーカスが外へ出たら中へ戻す", async () => {
    render(
      <>
        <button type="button">裏のボタン</button>
        <Modal onClose={vi.fn()} label="対話">
          <Button>閉じる</Button>
        </Modal>
      </>,
    );

    await act(async () => {
      screen.getByRole("button", { name: "裏のボタン" }).focus();
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "閉じる" }));
  });

  test("処理中のボタンには戻さない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <Button isLoading>保存中</Button>
        <input aria-label="名前" />
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByLabelText("名前"));
  });

  test("2枚重なっても、フォーカスを奪い合わない", async () => {
    const focusCalls = vi.spyOn(HTMLElement.prototype, "focus");

    render(
      <>
        <Modal onClose={vi.fn()} label="下">
          <Button>下のボタン</Button>
        </Modal>
        <Modal onClose={vi.fn()} label="上">
          <Button>上のボタン</Button>
        </Modal>
      </>,
    );

    const before = focusCalls.mock.calls.length;
    await act(async () => {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    });

    expect(focusCalls.mock.calls.length - before).toBeLessThan(5);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "上のボタン" }));
    focusCalls.mockRestore();
  });

  test("重なっているとき、Escape で閉じるのは上の1枚だけ", () => {
    const closeLower = vi.fn();
    const closeUpper = vi.fn();

    render(
      <>
        <Modal onClose={closeLower} label="下">
          <Button>下のボタン</Button>
        </Modal>
        <Modal onClose={closeUpper} label="上">
          <Button>上のボタン</Button>
        </Modal>
      </>,
    );

    fireEvent.keyDown(document, { key: "Escape" });

    expect(closeUpper).toHaveBeenCalledTimes(1);
    expect(closeLower).not.toHaveBeenCalled();
  });

  test("下のものが再描画されても、Escape で閉じるのは上の1枚のまま", () => {
    const closeNote = vi.fn();
    const closeModal = vi.fn();

    const note = (tick: number) => (
      <FloatingNote anchorEl={document.body} onClose={() => closeNote()} title={`付箋 ${tick}`}>
        <span>本文</span>
      </FloatingNote>
    );

    const noteView = render(note(0));
    render(
      <Modal onClose={closeModal} label="上">
        <Button>上のボタン</Button>
      </Modal>,
    );

    noteView.rerender(note(1));
    noteView.rerender(note(2));

    fireEvent.keyDown(document, { key: "Escape" });

    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(closeNote).not.toHaveBeenCalled();
  });

  test("中の要素が Escape を使ったら閉じない", () => {
    const onClose = vi.fn();

    render(
      <Modal onClose={onClose} label="対話">
        <input
          aria-label="タグ"
          onKeyDown={(e) => {
            if (e.key === "Escape") e.preventDefault();
          }}
        />
      </Modal>,
    );

    fireEvent.keyDown(screen.getByLabelText("タグ"), { key: "Escape" });

    expect(onClose).not.toHaveBeenCalled();
  });

  test("中の要素が使わなければ、Escape で閉じる", () => {
    const onClose = vi.fn();

    render(
      <Modal onClose={onClose} label="対話">
        <input aria-label="タグ" />
      </Modal>,
    );

    fireEvent.keyDown(screen.getByLabelText("タグ"), { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ])("変換を取り消す Esc（%s）では閉じない", (_, init) => {
    const onClose = vi.fn();

    render(
      <Modal onClose={onClose} label="対話">
        <input aria-label="タグ" />
      </Modal>,
    );

    fireEvent.keyDown(screen.getByLabelText("タグ"), { key: "Escape", ...init });

    expect(onClose).not.toHaveBeenCalled();
  });

  test("Tab の順から外したボタンを端に数えない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <div role="tablist">
          <button type="button" role="tab" tabIndex={-1}>
            選んでいない
          </button>
          <button type="button" role="tab" tabIndex={0}>
            選んでいる
          </button>
        </div>
        <Button>末尾</Button>
      </Modal>,
    );

    const selected = screen.getByRole("tab", { name: "選んでいる" });
    expect(document.activeElement).toBe(selected);

    fireEvent.keyDown(selected, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "末尾" }));

    const last = screen.getByRole("button", { name: "末尾" });
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(selected);
  });

  test("最初の要素から Shift+Tab で外へ出ない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <Button>先頭</Button>
        <Button>末尾</Button>
      </Modal>,
    );

    const first = screen.getByRole("button", { name: "先頭" });
    const last = screen.getByRole("button", { name: "末尾" });
    act(() => first.focus());

    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });

    expect(document.activeElement).toBe(last);
  });

  test("隠し入力は焦点の行き先に選ばない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <input type="hidden" name="dir" value="/" />
        <Button>先頭</Button>
        <Button>末尾</Button>
      </Modal>,
    );

    const first = screen.getByRole("button", { name: "先頭" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "末尾" }));
  });

  test("ブラウザの Tab が末尾の番兵に着いたら先頭へ、先頭の番兵なら末尾へ送る", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <input aria-label="先頭の欄" />
        <Button>末尾</Button>
      </Modal>,
    );
    const [start, end] = document.querySelectorAll<HTMLElement>("[data-focus-guard]");

    act(() => end.focus());
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "先頭の欄" }));

    act(() => start.focus());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "末尾" }));
  });

  test("番兵は Tab の端に数えない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <Button>先頭</Button>
        <Button>末尾</Button>
      </Modal>,
    );

    const last = screen.getByRole("button", { name: "末尾" });
    act(() => last.focus());
    fireEvent.keyDown(last, { key: "Tab" });

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "先頭" }));
  });
});

describe("Modal を閉じられない間", () => {
  test("Escape では閉じず、既定の動作も止めない。それでも下のモーダルには渡さない", () => {
    const onClose = vi.fn();
    const onCloseBelow = vi.fn();
    render(
      <>
        <Modal onClose={onCloseBelow} label="下">
          <button type="button">下のボタン</button>
        </Modal>
        <Modal onClose={onClose} label="保存中" closeOnEsc={false}>
          <button type="button">上のボタン</button>
        </Modal>
      </>,
    );

    const notPrevented = fireEvent.keyDown(document, { key: "Escape" });

    expect(notPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(onCloseBelow).not.toHaveBeenCalled();
  });
});
