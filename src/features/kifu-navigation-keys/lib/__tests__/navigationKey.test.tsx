// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { cleanup, render } from "@testing-library/react";

import { useKeybindingReceiver } from "@/entities/keybinding";
import { kifuListMarker } from "@/features/kifu-navigation-keys/lib/kifuListMarker";
import type { KifuNavigation } from "@/features/kifu-navigation-keys/lib/navigationKey";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * どこにフォーカスがあるとき、どのキーを棋譜の移動として受けるか。
 *
 * 受けすぎると、付箋に書いている間やモーダルの中で矢印を押したときに盤が動く。
 * 受けなさすぎると、押しても何も起きないだけで、画面には何も出ない。
 * ← → Home End はレジストリの割り当てを `useKeybindingReceiver` が受け、一覧の ↑ ↓ は一覧の固定のキー。
 * 表の出典は `docs/spec/features/keybindings.md` の「受けない条件」と「固定のキー」。
 */

const game = vi.hoisted(() => ({
  view: { hasKifu: true },
  goToStart: vi.fn(),
  previousMove: vi.fn(),
  nextMove: vi.fn(),
  goToEnd: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    useGame: (() => game) as unknown as typeof actual.useGame,
  };
  return mocked satisfies typeof import("@/entities/game");
});

const { useKifuNavigationKeys } =
  await import("@/features/kifu-navigation-keys/model/useKifuNavigationKeys");

/** 受けると決めたキー。表の列はこの6つ */
const KEYS = ["ArrowLeft", "ArrowRight", "Home", "End", "ArrowUp", "ArrowDown"] as const;

const SCREEN = {
  ArrowLeft: "previous",
  ArrowRight: "next",
  Home: "start",
  End: "end",
  ArrowUp: null,
  ArrowDown: null,
} satisfies Record<(typeof KEYS)[number], KifuNavigation | null>;

const LIST = { ...SCREEN, ArrowUp: "previous", ArrowDown: "next" } as const;

const NOTHING = {
  ArrowLeft: null,
  ArrowRight: null,
  Home: null,
  End: null,
  ArrowUp: null,
  ArrowDown: null,
} as const;

/** メイン画面の、フォーカスが来る場所 */
const PLACES: Record<string, { html: string; expected: Record<string, KifuNavigation | null> }> = {
  ツリーの行: { html: '<div id="at" role="button" tabindex="0">棋譜.kif</div>', expected: SCREEN },
  ボタン: { html: '<button id="at">検討を開始</button>', expected: SCREEN },
  棋譜の一覧: { html: '<div data-list id="at" tabindex="0"><div>24</div></div>', expected: LIST },
  棋譜の行の中のボタン: {
    html: '<div data-list tabindex="0"><div><button id="at">コメント</button></div></div>',
    expected: LIST,
  },
  ツリーの改名の欄: { html: '<input id="at" type="text" />', expected: NOTHING },
  複数行の欄: { html: '<textarea id="at"></textarea>', expected: NOTHING },
  選ぶ欄: { html: '<select id="at"><option>a</option></select>', expected: NOTHING },
  コメントの付箋の本文: {
    html: '<div contenteditable="true"><p id="at">本文</p></div>',
    expected: NOTHING,
  },
  コメントの付箋のボタン: {
    html: '<div role="dialog" aria-modal="false"><button id="at">閉じる</button></div>',
    expected: NOTHING,
  },
  編集できない部分: {
    html: '<div contenteditable="false"><button id="at">閉じる</button></div>',
    expected: SCREEN,
  },
};

type KeyOptions = KeyboardEventInit & { preventedBy?: string };

const MOVES = {
  goToStart: "start",
  previousMove: "previous",
  nextMove: "next",
  goToEnd: "end",
} as const satisfies Record<string, KifuNavigation>;

function Page() {
  useKeybindingReceiver();
  useKifuNavigationKeys();
  return null;
}

/** 画面の部品を置く場所。React のルートとは別に持つ */
let stage: HTMLElement;

/** `target` で `key` を押したら、棋譜の中をどう動いたか */
function press(target: Element, key: string, { preventedBy, ...init }: KeyOptions = {}) {
  vi.clearAllMocks();
  const prevent = (event: Event) => event.preventDefault();
  if (preventedBy) document.querySelector(preventedBy)?.addEventListener("keydown", prevent);
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
  );

  const moved = Object.entries(MOVES).filter(([operation]) => {
    return game[operation as keyof typeof MOVES].mock.calls.length > 0;
  });
  if (moved.length > 1) throw new Error("1回のキーで2つ動いた");
  return moved.length === 0 ? null : moved[0][1];
}

function place(html: string): HTMLElement {
  stage.innerHTML = html;
  for (const list of stage.querySelectorAll("[data-list]")) {
    for (const [name, value] of Object.entries(kifuListMarker)) list.setAttribute(name, value);
  }
  const at = document.getElementById("at");
  if (!at) throw new Error("#at が無い");
  return at;
}

beforeEach(() => {
  stage = document.createElement("div");
  document.body.append(stage);
  render(<Page />);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("フォーカスの場所", () => {
  for (const [name, { html, expected }] of Object.entries(PLACES)) {
    test.each(KEYS)(`${name}: %s`, (key) => {
      expect(press(place(html), key)).toBe(expected[key]);
    });
  }

  // 候補手や定跡の表のように、押してもフォーカスを持てない場所も、キーは `body` に届く。
  // ↑ ↓ を受けると、表を流そうとして盤が動く
  test.each(KEYS)("どこにもフォーカスが無い: %s", (key) => {
    expect(press(document.body, key)).toBe(SCREEN[key]);
  });
});

describe("ほかのキー", () => {
  test.each(["a", "Enter", " ", "Escape", "Tab", "PageUp", "PageDown"])("%s は受けない", (key) => {
    expect(press(document.body, key)).toBeNull();
  });

  test.each(["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)(
    "%s を押しながらの ← は受けない",
    (modifier) => {
      expect(press(document.body, "ArrowLeft", { [modifier]: true })).toBeNull();
    },
  );

  test("変換中の ← は受けない", () => {
    expect(press(document.body, "ArrowLeft", { isComposing: true })).toBeNull();
    expect(press(document.body, "ArrowLeft", { keyCode: 229 })).toBeNull();
  });

  test.each(["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)(
    "%s を押しながらの一覧の ↓ は受けない",
    (modifier) => {
      const list = place('<div data-list id="at" tabindex="0"></div>');
      expect(press(list, "ArrowDown")).toBe("next");
      expect(press(list, "ArrowDown", { [modifier]: true })).toBeNull();
    },
  );
});

describe("先に受けた部品があるとき", () => {
  test("ドックのタブ列が受けた ← は受けない", () => {
    const tab = place('<div role="tablist"><button id="at" role="tab">検討</button></div>');

    expect(press(tab, "ArrowLeft", { preventedBy: '[role="tablist"]' })).toBeNull();
  });

  test("タブ列が受けなかった Home は受ける", () => {
    const tab = place('<div role="tablist"><button id="at" role="tab">検討</button></div>');

    expect(press(tab, "Home")).toBe("start");
  });
});

describe("画面を覆うものが開いているとき", () => {
  test.each([
    ["モーダル", '<div role="dialog" aria-modal="true"></div>'],
    ["右クリックや分岐のメニュー", '<div role="menu"></div>'],
  ])("%s", (_, covering) => {
    stage.innerHTML = `${covering}<button id="at">検討を開始</button>`;

    expect(press(document.getElementById("at")!, "ArrowRight")).toBeNull();
    expect(press(document.body, "End")).toBeNull();
  });

  test("手の操作のメニューが開いている間は、一覧の ↓ も受けない", () => {
    stage.innerHTML = '<div role="menu"></div><div data-list id="at" tabindex="0"></div>';
    for (const [name, value] of Object.entries(kifuListMarker)) {
      stage.querySelector("[data-list]")!.setAttribute(name, value);
    }

    expect(press(document.getElementById("at")!, "ArrowDown")).toBeNull();
  });

  // 付箋は開いたまま局面を動かして見比べるもの。覆うものには数えない
  test("付箋は、外にフォーカスがあれば受ける", () => {
    stage.innerHTML =
      '<div role="dialog"><div contenteditable="true">本文</div></div><button id="at">検討</button>';

    expect(press(document.getElementById("at")!, "ArrowRight")).toBe("next");
  });
});
