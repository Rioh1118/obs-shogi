// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useEffect, useRef } from "react";

import { useCommandHandlers } from "@/entities/keybinding/model/commandHandlers";
import {
  adoptKeybindingsFile,
  forgetKeybindingsFile,
} from "@/entities/keybinding/model/keybindingsStore";
import { usePendingKeys } from "@/entities/keybinding/model/pendingKeys";
import { useKeybindingReceiver } from "@/entities/keybinding/model/useKeybindingReceiver";
import { useKeyRecorder } from "@/entities/keybinding/model/useKeyRecorder";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import { SEQUENCE_TIMEOUT_MS } from "@/entities/keybinding/lib/pendingSequence";

/**
 * `keybindings.json` で変えた割り当てを `useKeybindingReceiver` が受けることと、続けて打つキーの続きを待つ間の動き
 * （仕様の「続けて打つキーと修飾キーの2回押し」と「状態」の「続けて打つキー」、AC-K26 AC-K32〜AC-K34 AC-K55 AC-K56）
 */

const previous = vi.fn();
const next = vi.fn();
const openFileSearch = vi.fn();
const closeModal = vi.fn();
const nextHit = vi.fn();
/** 文字の欄が自分で受ける Esc（棋譜検索の欄の「語を消す」と同じ形。`defaultPrevented` を見ない） */
const fieldEscape = vi.fn();

/** モーダルの Esc。`Modal` と同じく `document` で聞き、先に受けたキーなら降りる */
function useEscapeCloses(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
}

function PendingShown() {
  const keys = usePendingKeys();
  return keys && <output aria-label="待っている">{keys.join(" ")}</output>;
}

function Page({ modal = false }: { modal?: boolean }) {
  const root = useRef<HTMLElement>(null);
  useKeybindingReceiver();
  useCommandHandlers("workspace", {
    "kifu.previous": { run: previous },
    "kifu.next": { run: next },
    "fileSearch.open": { run: openFileSearch },
  });
  useCommandHandlers("positionSearch", { "positionSearch.nextHit": { run: nextHit } }, root);
  useEscapeCloses(closeModal);
  return (
    <>
      {/* 押すものの上の Space はボタンが受ける（受けない条件6）ので、押すものでない所で押す */}
      <div tabIndex={-1}>外</div>
      <button type="button">ボタン</button>
      <input
        aria-label="欄"
        onKeyDown={(e) => {
          if (e.key === "Escape") fieldEscape();
        }}
      />
      {/* ドックのタブ列と同じく、修飾キーの無い ← → だけを固定のキーとして受ける */}
      <div
        role="tablist"
        tabIndex={0}
        aria-label="タブ列"
        onKeyDown={(e) => {
          const unmodified = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
          if (unmodified && (e.key === "ArrowLeft" || e.key === "ArrowRight")) e.preventDefault();
        }}
      />
      <PendingShown />
      {modal && (
        <div role="dialog" aria-modal="true">
          <section ref={root} tabIndex={-1} aria-label="局面検索" />
        </div>
      )}
    </>
  );
}

function press(target: Element, init: KeyboardEventInit) {
  let prevented = false;
  act(() => {
    prevented = !fireEvent.keyDown(target, init);
  });
  return { prevented };
}

function doubleTap(target: Element, key: string, flag: "shiftKey" | "ctrlKey" | "altKey") {
  for (let i = 0; i < 2; i += 1) {
    act(() => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, [flag]: true, bubbles: true }));
      target.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
    });
  }
}

const SPACE = { key: " ", code: "Space" };
const F = { key: "f", code: "KeyF" };
const G = { key: "g", code: "KeyG" };
const LEFT = { key: "ArrowLeft", code: "ArrowLeft" };
const ESC = { key: "Escape", code: "Escape" };

/** 仕様の「ファイル」の節の例の2件 */
const EXAMPLE = [
  { command: "fileSearch.open", key: "space f f" },
  { command: "-fileSearch.open", key: "shift shift" },
];

function fileWith(entries: unknown[]) {
  act(() => {
    adoptKeybindingsFile({ stage: "read", version: 1, entries });
  });
}

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});

afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("ファイルの割り当てで受ける", () => {
  test("受けない条件2: 割り当てを読み終えるまでは、既定のキーも受けない", () => {
    forgetKeybindingsFile();
    const view = render(<Page />);

    expect(press(view.getByText("外"), LEFT)).toEqual({ prevented: false });
    expect(previous).not.toHaveBeenCalled();

    act(() => {
      adoptKeybindingsFile({ stage: "missing" });
    });
    press(view.getByText("外"), LEFT);
    expect(previous).toHaveBeenCalledTimes(1);
  });

  test("例の2件: Space F F で棋譜検索が開き、Shift の2回押しでは開かない（AC-K26）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);
    const outside = view.getByText("外");

    doubleTap(outside, "Shift", "shiftKey");
    expect(openFileSearch).not.toHaveBeenCalled();

    press(outside, SPACE);
    press(outside, F);
    press(outside, F);
    expect(openFileSearch).toHaveBeenCalledTimes(1);
  });

  test("読み直して変わった割り当てで受ける（AC-K27）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);
    fileWith([]);

    doubleTap(view.getByText("外"), "Shift", "shiftKey");
    expect(openFileSearch).toHaveBeenCalledTimes(1);
  });

  test("Ctrl と Alt の2回押しで開く（AC-K55）", () => {
    const view = render(<Page />);
    fileWith([
      { command: "fileSearch.open", key: "ctrl ctrl" },
      { command: "fileSearch.open", key: "alt alt" },
    ]);

    doubleTap(view.getByText("外"), "Control", "ctrlKey");
    doubleTap(view.getByText("外"), "Alt", "altKey");
    expect(openFileSearch).toHaveBeenCalledTimes(2);
  });

  test("⌥← を「前の手」に足すと、タブ列の上でも動き、文字の欄の中では動かない（AC-K56）", () => {
    const view = render(<Page />);
    fileWith([{ command: "kifu.previous", key: "alt+left" }]);
    const altLeft = { ...LEFT, altKey: true };

    press(view.getByText("外"), altLeft);
    press(view.getByLabelText("タブ列"), altLeft);
    expect(previous).toHaveBeenCalledTimes(2);

    expect(press(view.getByLabelText("欄"), altLeft)).toEqual({ prevented: false });
    expect(previous).toHaveBeenCalledTimes(2);
  });
});

describe("続けて打つキー", () => {
  test("1打目で既定の動作を止めて待ち、押したキーを出す（AC-K34）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);

    expect(press(view.getByText("外"), SPACE)).toEqual({ prevented: true });
    expect(view.getByLabelText("待っている").textContent).toBe("Space");
    press(view.getByText("外"), F);
    expect(view.getByLabelText("待っている").textContent).toBe("Space F");
  });

  test("5秒以内に続ければ着き、5秒待つと待つのをやめる（AC-K32）", () => {
    vi.useFakeTimers();
    const view = render(<Page />);
    fileWith(EXAMPLE);
    const outside = view.getByText("外");

    press(outside, SPACE);
    act(() => vi.advanceTimersByTime(SEQUENCE_TIMEOUT_MS - 1));
    press(outside, F);
    act(() => vi.advanceTimersByTime(SEQUENCE_TIMEOUT_MS - 1));
    press(outside, F);
    expect(openFileSearch).toHaveBeenCalledTimes(1);

    press(outside, SPACE);
    act(() => vi.advanceTimersByTime(SEQUENCE_TIMEOUT_MS));
    expect(view.queryByLabelText("待っている")).toBeNull();
    press(outside, F);
    press(outside, F);
    expect(openFileSearch).toHaveBeenCalledTimes(1);
  });

  test("続きに無いキーで待つのをやめ、そのキーを初めから受け直す（AC-K33）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);

    press(view.getByText("外"), SPACE);
    expect(press(view.getByText("外"), LEFT)).toEqual({ prevented: true });
    expect(previous).toHaveBeenCalledTimes(1);
    expect(view.queryByLabelText("待っている")).toBeNull();
  });

  test("続きに無いキーが別の割り当ての始まりなら、また待つ", () => {
    const view = render(<Page />);
    fileWith([...EXAMPLE, { command: "kifu.next", key: "g g" }]);
    const outside = view.getByText("外");

    press(outside, SPACE);
    press(outside, G);
    expect(view.getByLabelText("待っている").textContent).toBe("G");
    press(outside, G);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("Esc は待つのをやめるだけで、モーダルを閉じない（AC-K34）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);

    press(view.getByText("外"), SPACE);
    expect(press(view.getByText("外"), ESC)).toEqual({ prevented: true });
    expect(closeModal).not.toHaveBeenCalled();
    expect(view.queryByLabelText("待っている")).toBeNull();

    // 待っていなければ、Esc はモーダルが受ける
    press(view.getByText("外"), ESC);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("待つ間の Esc は、文字の欄の Esc にも届かない", () => {
    const view = render(<Page />);
    fileWith([{ command: "kifu.next", key: "ctrl+k g" }]);
    const field = view.getByLabelText("欄");

    press(field, { key: "k", code: "KeyK", ctrlKey: true });
    expect(view.getByLabelText("待っている").textContent).toBe("Ctrl+K");
    press(field, ESC);
    expect(fieldEscape).not.toHaveBeenCalled();
  });

  test("ウィンドウからフォーカスが外れたら待つのをやめる（AC-K34）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);

    press(view.getByText("外"), SPACE);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(view.queryByLabelText("待っている")).toBeNull();
    press(view.getByText("外"), F);
    press(view.getByText("外"), F);
    expect(openFileSearch).not.toHaveBeenCalled();
  });

  test("待つ間は、部品より先に受ける。続きのキーは部品に渡さない", () => {
    const view = render(<Page />);
    fileWith([{ command: "kifu.next", key: "g left" }]);
    const tabs = view.getByLabelText("タブ列");
    const tabListSaw = vi.fn();
    tabs.addEventListener("keydown", tabListSaw);

    press(tabs, G);
    press(tabs, LEFT);
    expect(next).toHaveBeenCalledTimes(1);
    expect(previous).not.toHaveBeenCalled();
    expect(tabListSaw).toHaveBeenCalledTimes(1);
  });

  test("修飾キーを押しただけでは、押し続けの繰り返しでも、待つのをやめない", () => {
    const view = render(<Page />);
    fileWith([{ command: "kifu.next", key: "space shift+f" }]);
    const outside = view.getByText("外");

    press(outside, SPACE);
    press(outside, { ...SPACE, repeat: true });
    press(outside, { key: "Shift", code: "ShiftLeft", shiftKey: true });
    press(outside, { ...F, key: "F", shiftKey: true });
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("待つ間の修飾キーの2回押しは数えない。Shift F の Shift を、Shift の2回押しに読まない", () => {
    const view = render(<Page />);
    // 既定の Shift の2回押し（棋譜検索を開く）を残したまま、Space を始まりに持つ割り当てを足す
    fileWith([{ command: "kifu.next", key: "space f" }]);
    const outside = view.getByText("外");

    press(outside, SPACE);
    doubleTap(outside, "Shift", "shiftKey");
    expect(openFileSearch).not.toHaveBeenCalled();
    expect(view.getByLabelText("待っている").textContent).toBe("Space");
  });

  test("文字の欄の中と、押すものの上では待ち始めない（受けない条件5と6）", () => {
    const view = render(<Page />);
    fileWith(EXAMPLE);

    expect(press(view.getByLabelText("欄"), SPACE)).toEqual({ prevented: false });
    expect(press(view.getByText("ボタン"), SPACE)).toEqual({ prevented: false });
    expect(view.queryByLabelText("待っている")).toBeNull();
  });

  test("内側の場所が始まりを持てば、外側は見ない。受ける場所が効いていなければ、待ち始めない", () => {
    const view = render(<Page modal />);
    fileWith([{ command: "positionSearch.nextHit", key: "g g" }]);

    press(view.getByLabelText("局面検索"), G);
    press(view.getByLabelText("局面検索"), G);
    expect(nextHit).toHaveBeenCalledTimes(1);

    // モーダルの外（作業画面はモーダルに覆われている）
    expect(press(view.getByText("外"), G)).toEqual({ prevented: false });
  });
});

/** 設定の記録の欄と同じ形。押したキーを出す */
function RecordingField({ onEnter }: { onEnter?: () => void }) {
  const { recorded, fieldProps } = useKeyRecorder({ onEnter });
  return (
    <div tabIndex={0} aria-label="記録の欄" {...fieldProps}>
      {recorded.kind === "keys" ? keyLabel(recorded.sequence, "macos") : recorded.kind}
    </div>
  );
}

describe("記録の欄にフォーカスがある間（仕様の「キーを記録するダイアログ」）", () => {
  test("欄がキーを受け、割り当ても修飾キーの2回押しも動かない。フォーカスが外れると戻る", () => {
    const view = render(
      <>
        <Page />
        <RecordingField />
      </>,
    );
    const field = view.getByLabelText("記録の欄");
    act(() => field.focus());

    expect(press(field, LEFT)).toEqual({ prevented: true });
    expect(previous).not.toHaveBeenCalled();
    expect(field.textContent).toBe("←");

    doubleTap(field, "Shift", "shiftKey");
    expect(openFileSearch).not.toHaveBeenCalled();
    expect(field.textContent).toBe("←");

    // Esc は欄が通し、モーダルが閉じる。`useKeybindingReceiver` は受けない
    expect(press(field, ESC)).toEqual({ prevented: true });
    expect(closeModal).toHaveBeenCalledTimes(1);

    act(() => field.blur());
    doubleTap(view.getByText("外"), "Shift", "shiftKey");
    expect(openFileSearch).toHaveBeenCalledTimes(1);
  });

  test("Enter を渡せば Enter は記録せずに決める。押し続けの繰り返しでは決め直さない", () => {
    const decide = vi.fn();
    const view = render(<RecordingField onEnter={decide} />);
    const field = view.getByLabelText("記録の欄");
    act(() => field.focus());
    press(field, { key: "Enter", code: "Enter" });
    press(field, { key: "Enter", code: "Enter", repeat: true });
    expect(decide).toHaveBeenCalledTimes(1);
    expect(field.textContent).toBe("none");
  });

  test("続きを待っている間にフォーカスが入ったら、待つのをやめて欄が受ける", () => {
    fileWith(EXAMPLE);
    const view = render(
      <>
        <Page />
        <RecordingField />
      </>,
    );
    press(view.getByText("外"), SPACE);
    expect(view.getByLabelText("待っている").textContent).toBe("Space");

    const field = view.getByLabelText("記録の欄");
    act(() => field.focus());
    press(field, F);
    press(field, F);
    expect(openFileSearch).not.toHaveBeenCalled();
    expect(view.queryByLabelText("待っている")).toBeNull();
    expect(field.textContent).toBe("F F");
  });
});
