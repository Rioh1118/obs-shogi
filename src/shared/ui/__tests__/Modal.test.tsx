// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import Modal from "@/shared/ui/Modal";
import Button from "@/shared/ui/Button/Button";
import FloatingNote from "@/shared/ui/floating-note/FloatingNote";

/**
 * モーダルは**開いたままフォーカスを失う**ことがある。フォーカスを持つ要素が
 * `disabled` になるとブラウザは blur し、行き先は `<body>` になる。
 * `#modal-root` は `#root` の後ろにあるので、そこからの Tab は
 * オーバーレイの裏のアプリ本体へ入っていく。
 *
 * マウント時にフォーカスを移すだけでは、この経路を通らない。
 */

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
    // モーダルがタブを外さずに `hidden` で隠す作りがある（`create-file`）。
    // `querySelectorAll` は `display: none` を除かないので、隠れたタブの中の
    // ボタンが先頭に来ると、開いた瞬間の焦点が**取れない要素**へ向かう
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

    // 隠れているものを端に数えると、ここで折り返しが起きずにモーダルの外へ抜ける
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

  /**
   * 開いている間にフォーカスが外へ出たら中へ戻す。`disabled` になった要素からの
   * blur も、Tab で末尾を越えたのも、行き着く先は「カードの外」で同じ。
   */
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

  // 処理中のボタンは disabled なので、そこへ戻すとまた外へ出る
  test("処理中のボタンには戻さない", () => {
    render(
      <Modal onClose={vi.fn()} label="対話">
        <Button isLoading>保存中</Button>
        <input aria-label="名前" />
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByLabelText("名前"));
  });

  /**
   * 重なりは特殊な状況ではない。作成フォームで既にある名前を出すと、その上に
   * 衝突ダイアログが載る。1枚ごとに独立して奪い返すと、`focus()` が同期で
   * イベントを撒き続けてマイクロタスクキューが空にならず、画面が固まる。
   */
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
      // マイクロタスクを何度か流す。奪い合っていればここで発散する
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

  /**
   * 下にいる付箋は、盤を動かすたびに再描画される。そのときに重なりへ積み直すと
   * 自分が最上位へ登り直し、上のモーダルから Escape と閉じ込めを奪う。
   * `onClose={() => ...}` のようにその場で作る関数を渡すのは普通の書き方なので、
   * それだけで起きる形にしてはいけない
   */
  test("下のものが再描画されても、Escape で閉じるのは上の1枚のまま", () => {
    const closeNote = vi.fn();
    const closeModal = vi.fn();

    // 付箋とモーダルは別々の親の下にいる。付箋だけが再描画される
    const note = (tick: number) => (
      <FloatingNote open anchorEl={null} onClose={() => closeNote()} title={`付箋 ${tick}`}>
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

  /**
   * 中の入力が Escape を自分の用途に使う経路がある（`TagsInput` は打ちかけの
   * 文字を消す）。キャプチャフェーズで聞くと、そこへ届く前に必ず閉じてしまい、
   * 打ちかけどころかフォームの入力が全部消える
   */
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

  // 変換を取り消す Esc は日本語入力のもの。keyCode 229 は `isComposing` が偽のまま届く形（W5-14）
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

  // タブの並びと択一は、選んでいない項目を Tab の順から外す（`shared/lib/rovingFocus.ts`）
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

  // 選択の欄は値を `<input type="hidden">` で持つ（`shared/ui/Form/Select.tsx`）。focus() が効かない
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

  /**
   * WebKit の Tab はボタンを飛ばし、Option+Tab は飛ばさない。端の判定がブラウザの Tab の順と合わないと、
   * フォーカスは文書の外へ出てから引き戻され、折り返した先に輪が出ない。
   * カードの両端の番兵は、ブラウザ自身の Tab の順で端に着いたことを知らせる
   */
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
