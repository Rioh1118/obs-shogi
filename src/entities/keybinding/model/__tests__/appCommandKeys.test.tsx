// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  adoptKeybindingsFile,
  forgetKeybindingsFile,
} from "@/entities/keybinding/model/keybindingsStore";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { useCommandHandlers } from "@/entities/keybinding/model/commandHandlers";
import { useKeybindingReceiver } from "@/entities/keybinding/model/useKeybindingReceiver";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * アプリ全体と作業画面の既定のキーを、OS ごとに `useKeybindingReceiver` が受けるか（`docs/spec/features/keybindings.md` の第2範囲）。
 *
 * `useKeybindingReceiver` は描いたときの `userAgent` で OS を決めるので、描く前に差し替える。
 */

const run = {
  settings: vi.fn(),
  guide: vi.fn(),
  pov: vi.fn(),
  quit: vi.fn(),
  minimize: vi.fn(),
};

const USER_AGENTS = {
  macos: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131.0",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15",
};

function Page({ modal = false }: { modal?: boolean }) {
  useKeybindingReceiver();
  useCommandHandlers("app", {
    "guide.open": { run: run.guide },
    "app.quit": { run: run.quit },
    "window.minimize": { run: run.minimize },
  });
  useCommandHandlers("workspace", {
    "settings.open": { run: run.settings },
    "board.togglePov": { run: run.pov },
  });
  return (
    <>
      <button type="button">外</button>
      <input aria-label="名前の欄" />
      {modal && (
        <div role="dialog" aria-modal="true">
          <input aria-label="モーダルの欄" />
        </div>
      )}
    </>
  );
}

function renderOn(platform: keyof typeof USER_AGENTS, modal = false) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(USER_AGENTS[platform]);
  return render(<Page modal={modal} />);
}

/** 押して、既定の動作を止めたかを返す */
function press(target: Element, init: KeyboardEventInit) {
  return { prevented: !fireEvent.keyDown(target, init) };
}

const COMMA = { key: ",", code: "Comma" };
const QUESTION = { key: "?", code: "Slash", shiftKey: true };
const T = { key: "t", code: "KeyT" };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.values(run).forEach((fn) => fn.mockClear());
});

describe("設定を開く（AC-K11、AC-K12）", () => {
  test("macOS の ⌘, は、文字の欄の中でも設定を開く", () => {
    const view = renderOn("macos");

    expect(press(view.getByText("外"), { ...COMMA, metaKey: true })).toEqual({ prevented: true });
    expect(press(view.getByLabelText("名前の欄"), { ...COMMA, metaKey: true })).toEqual({
      prevented: true,
    });
    expect(run.settings).toHaveBeenCalledTimes(2);
  });

  // 止めないので、キーは macOS のメニューへ届く。メニューの項目が灰色なのは `appMenu.test.ts` が見る
  test("モーダルが開いていると、受けず、既定の動作も止めない", () => {
    const view = renderOn("macos", true);

    expect(press(view.getByLabelText("モーダルの欄"), { ...COMMA, metaKey: true })).toEqual({
      prevented: false,
    });
    expect(run.settings).not.toHaveBeenCalled();
  });

  test("Windows と Linux は Ctrl+,", () => {
    const view = renderOn("windows");

    press(view.getByText("外"), { ...COMMA, metaKey: true });
    expect(run.settings).not.toHaveBeenCalled();
    press(view.getByText("外"), { ...COMMA, ctrlKey: true });
    expect(run.settings).toHaveBeenCalledTimes(1);
  });
});

describe("ガイドを開く（AC-K14）", () => {
  test("macOS の ⌘? は、モーダルの中の文字の欄でも開く", () => {
    const view = renderOn("macos", true);

    expect(press(view.getByLabelText("モーダルの欄"), { ...QUESTION, metaKey: true })).toEqual({
      prevented: true,
    });
    expect(run.guide).toHaveBeenCalledTimes(1);
  });

  test.each(["windows", "linux"] as const)("%s の F1 は、文字の欄でも開く", (platform) => {
    const view = renderOn(platform, true);

    press(view.getByLabelText("モーダルの欄"), { key: "F1", code: "F1" });
    expect(run.guide).toHaveBeenCalledTimes(1);
  });
});

describe("押し続け（AC-K52）", () => {
  test("⌘T を押し続けても、視点は1回だけ入れ替わる", () => {
    const view = renderOn("macos");
    const button = view.getByText("外");

    press(button, { ...T, metaKey: true });
    press(button, { ...T, metaKey: true, repeat: true });
    expect(run.pov).toHaveBeenCalledTimes(1);
  });

  test("繰り返しは呼ばずに止める。止めないと macOS のメニューの項目に届き、押し続けの間ずっと動く", () => {
    const view = renderOn("macos");
    const button = view.getByText("外");

    press(button, { ...COMMA, metaKey: true });
    expect(press(button, { ...COMMA, metaKey: true, repeat: true })).toEqual({ prevented: true });
    expect(run.settings).toHaveBeenCalledTimes(1);
  });
});

describe("終了と最小化", () => {
  test("Linux の Ctrl+Q で終了する。Windows は OS の Alt+F4 に任せ、受けない（AC-K23）", () => {
    let view = renderOn("linux");
    press(view.getByText("外"), { key: "q", code: "KeyQ", ctrlKey: true });
    expect(run.quit).toHaveBeenCalledTimes(1);

    cleanup();
    view = renderOn("windows");
    expect(press(view.getByText("外"), { key: "q", code: "KeyQ", ctrlKey: true })).toEqual({
      prevented: false,
    });
    expect(run.quit).toHaveBeenCalledTimes(1);
  });

  // ⌘Q ⌘M はメニューの項目が受ける。止めると、メニューが動かない（V2-2）
  test("macOS の ⌘Q ⌘M はページが受けず、メニューへ渡す", () => {
    const view = renderOn("macos");

    for (const key of ["q", "m"]) {
      expect(
        press(view.getByText("外"), { key, code: `Key${key.toUpperCase()}`, metaKey: true }),
      ).toEqual({ prevented: false });
    }
    expect(run.quit).not.toHaveBeenCalled();
    expect(run.minimize).not.toHaveBeenCalled();
  });
});

describe("割り当てない標準のキー（AC-K21）", () => {
  test.each(["w", "s", "f"])("macOS の ⌘%s は何も起こさず、止めない", (key) => {
    const view = renderOn("macos");

    expect(
      press(view.getByText("外"), { key, code: `Key${key.toUpperCase()}`, metaKey: true }),
    ).toEqual({ prevented: false });
    expect(Object.values(run).every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });
});
