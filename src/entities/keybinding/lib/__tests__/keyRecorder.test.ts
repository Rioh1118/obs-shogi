import { describe, expect, test } from "vitest";
import {
  EMPTY_RECORDER,
  recordKey,
  settleRecorder,
  type RecorderEvent,
  type RecorderState,
} from "@/entities/keybinding/lib/keyRecorder";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import type { Platform } from "@/shared/lib/platform";

/** 記録の欄の受け方（仕様の「キーを記録するダイアログ」の修飾キーの箇条、AC-K62） */

type Press = Partial<RecorderEvent> & { key: string; at: number };

const CODES: Record<string, string> = {
  Shift: "ShiftLeft",
  Control: "ControlLeft",
  Alt: "AltLeft",
  Meta: "MetaLeft",
  " ": "Space",
  Enter: "Enter",
  ArrowRight: "ArrowRight",
};

function event(type: RecorderEvent["type"], press: Press): RecorderEvent {
  const { key, at, ...rest } = press;
  return {
    type,
    key,
    code: CODES[key] ?? (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key),
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    repeat: false,
    timeStamp: at,
    ...rest,
  };
}

/** 押して離す。修飾キーは、押している間のフラグ（`shiftKey` など）も立てる */
function tap(state: RecorderState, press: Press, platform: Platform = "macos") {
  const held = {
    Shift: { shiftKey: true },
    Control: { ctrlKey: true },
    Alt: { altKey: true },
    Meta: { metaKey: true },
  }[press.key];
  const down = recordKey(state, event("keydown", { ...press, ...held }), platform);
  return recordKey(down, event("keyup", { ...press, at: press.at + 50 }), platform);
}

function run(presses: Press[], platform: Platform = "macos") {
  return presses.reduce((state, press) => tap(state, press, platform), EMPTY_RECORDER);
}

function shown(state: RecorderState, platform: Platform = "macos") {
  const { recorded } = state;
  if (recorded.kind === "keys") return keyLabel(recorded.sequence, platform);
  if (recorded.kind === "refused") return `${recorded.subject}|${recorded.reason}`;
  return recorded.kind;
}

describe("打鍵を並べる", () => {
  test("修飾キーを押したまま別のキーを押すと1打。3打まで並べる", () => {
    const state = run([
      { key: "g", metaKey: true, at: 0 },
      { key: " ", at: 500 },
      { key: "f", at: 1000 },
    ]);
    expect(shown(state)).toBe("⌘G Space F");
  });

  test("4打目を押すと、そのキーから並べ直す（AC-K62）", () => {
    const state = run([
      { key: " ", at: 0 },
      { key: "f", at: 500 },
      { key: "f", at: 1000 },
      { key: "ArrowRight", at: 1500 },
    ]);
    expect(shown(state)).toBe("→");
  });

  test("押し続けの繰り返しは並べない", () => {
    const down = recordKey(EMPTY_RECORDER, event("keydown", { key: "f", at: 0 }), "macos");
    const again = recordKey(down, event("keydown", { key: "f", at: 30, repeat: true }), "macos");
    expect(shown(again)).toBe("F");
  });

  test("Enter も1打として並べる（決めるかは欄の持ち主が先に見る）", () => {
    expect(shown(run([{ key: "Enter", at: 0 }]))).toBe("Enter");
  });
});

describe("修飾キーだけ", () => {
  test("欄が空のとき、300ms 以内に同じ修飾キーを2回押して離すと2回押し", () => {
    expect(
      shown(
        run([
          { key: "Shift", at: 0 },
          { key: "Shift", at: 200 },
        ]),
      ),
    ).toBe("Shift Shift");
    expect(
      shown(
        run(
          [
            { key: "Control", at: 0 },
            { key: "Control", at: 200 },
          ],
          "windows",
        ),
        "windows",
      ),
    ).toBe("Ctrl Ctrl");
  });

  test("2回の間が 300ms を超えると2回押しにならない", () => {
    expect(
      shown(
        run([
          { key: "Shift", at: 0 },
          { key: "Shift", at: 400 },
        ]),
      ),
    ).toBe("none");
  });

  test("間が空いた2回目は、次の2回押しの1回目になる", () => {
    const shifts = run([
      { key: "Shift", at: 0 },
      { key: "Shift", at: 400 },
      { key: "Shift", at: 600 },
    ]);
    expect(shown(shifts)).toBe("Shift Shift");
  });

  test("2回目を 300ms 以内に押しても、離したのが 300ms を超えれば2回押しにならない", () => {
    const first = tap(EMPTY_RECORDER, { key: "Shift", at: 0 });
    const down = recordKey(
      first,
      event("keydown", { key: "Shift", shiftKey: true, at: 250 }),
      "macos",
    );
    const late = recordKey(down, event("keyup", { key: "Shift", at: 400 }), "macos");
    expect(shown(late)).toBe("none");
    const inTime = recordKey(down, event("keyup", { key: "Shift", at: 340 }), "macos");
    expect(shown(inTime)).toBe("Shift Shift");
  });

  test("1回だけ押して離し、300ms 押さなければ、何も入れずに知らせる。その後の F は F になる", () => {
    const once = run([{ key: "Shift", at: 0 }]);
    expect(shown(settleRecorder(once, 300))).toBe("none");
    const settled = settleRecorder(once, 400);
    expect(shown(settled)).toBe("lonelyModifier");
    expect(shown(tap(settled, { key: "f", at: 500 }))).toBe("F");
  });

  test("欄に打鍵があるときは、修飾キーだけを押しても記録しない。2回押しの後のキーは並べ直す", () => {
    const space = run([{ key: " ", at: 0 }]);
    const shifts = tap(tap(space, { key: "Shift", at: 500 }), { key: "Shift", at: 700 });
    expect(shown(settleRecorder(shifts, 2000))).toBe("Space");

    const double = run([
      { key: "Shift", at: 0 },
      { key: "Shift", at: 200 },
    ]);
    expect(shown(tap(double, { key: "f", at: 600 }))).toBe("F");
  });

  test("ほかの修飾キーも押していれば数えない", () => {
    const first = tap(EMPTY_RECORDER, { key: "Shift", at: 0 });
    const withCtrl = tap(first, { key: "Shift", at: 200, ctrlKey: true });
    expect(shown(withCtrl)).toBe("none");
  });

  test("⌘ の2回押しは断る。Windows キーの2回押しも断る", () => {
    expect(
      shown(
        run([
          { key: "Meta", at: 0 },
          { key: "Meta", at: 200 },
        ]),
      ),
    ).toBe("⌘ の2回押しは|Siri に入力するのに OS が使う");
    expect(
      shown(
        run(
          [
            { key: "Meta", at: 0 },
            { key: "Meta", at: 200 },
          ],
          "windows",
        ),
      ),
    ).toBe("Win の2回押しは|OS のために取ってある");
  });
});

describe("断った後と、1回だけの修飾キーの後", () => {
  test("どちらも欄は空と同じ。キーなら1打目から、修飾キーの2回押しなら2回押しになる", () => {
    const refused = run([
      { key: "Meta", at: 0 },
      { key: "Meta", at: 200 },
    ]);
    expect(shown(tap(refused, { key: "f", at: 1000 }))).toBe("F");
    expect(shown(tap(tap(refused, { key: "Shift", at: 1000 }), { key: "Shift", at: 1200 }))).toBe(
      "Shift Shift",
    );

    const lonely = settleRecorder(run([{ key: "Alt", at: 0 }]), 400);
    expect(shown(tap(tap(lonely, { key: "Alt", at: 1000 }), { key: "Alt", at: 1200 }))).toBe(
      "Option Option",
    );
  });
});

describe("日本語入力のキー", () => {
  test("`code` で分からない半角/全角は `key` で断る。英数とかなは `code` のまま1打にする", () => {
    expect(shown(run([{ key: "Zenkaku", code: "Backquote", at: 0 }]))).toBe(
      "Zenkaku は|日本語入力が使う",
    );
    expect(shown(run([{ key: "Eisu", code: "Lang2", at: 0 }]))).toBe("Lang2");
  });
});
