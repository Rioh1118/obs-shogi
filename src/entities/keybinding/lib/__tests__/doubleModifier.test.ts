import { describe, expect, it } from "vitest";
import {
  DOUBLE_MODIFIER_WINDOW_MS,
  DoubleModifierDetector,
  type ModifierKeyEvent,
} from "@/entities/keybinding/lib/doubleModifier";

const NONE = { ctrl: false, alt: false, shift: false, meta: false };

/** Shift の出来事。押している間は `shiftKey` が真で、離した出来事では偽になる */
const ev = (
  type: ModifierKeyEvent["type"],
  timeStamp: number,
  over: Partial<ModifierKeyEvent> = {},
): ModifierKeyEvent => ({
  type,
  key: "Shift",
  repeat: false,
  modifiers: { ...NONE, shift: type === "keydown" },
  ignored: false,
  timeStamp,
  ...over,
});

/** 出来事を順に渡し、2回押しを返した回数を数える */
function fires(events: ModifierKeyEvent[]): number {
  const d = new DoubleModifierDetector();
  return events.filter((e) => d.feed(e) !== null).length;
}

/** 出来事を順に渡し、2回押しと答えた修飾キーを並べる */
function detected(events: ModifierKeyEvent[]) {
  const d = new DoubleModifierDetector();
  return events.map((e) => d.feed(e)).filter((m) => m !== null);
}

describe("Shift の2回押し", () => {
  it("1回目を離してから上限の時間内に2回目を離すと、1回だけ開く", () => {
    expect(fires([ev("keydown", 0), ev("keyup", 50), ev("keydown", 150), ev("keyup", 200)])).toBe(
      1,
    );
  });

  it("上限ちょうどまでは開き、超えたら開かない", () => {
    const at = (gap: number) =>
      fires([ev("keydown", 0), ev("keyup", 10), ev("keydown", 20), ev("keyup", 10 + gap)]);
    expect(at(DOUBLE_MODIFIER_WINDOW_MS)).toBe(1);
    expect(at(DOUBLE_MODIFIER_WINDOW_MS + 1)).toBe(0);
  });

  it("Shift を押している間に別のキーを押したら数えない（大文字を打った）", () => {
    expect(
      fires([
        ev("keydown", 0),
        ev("keydown", 10, { key: "A" }),
        ev("keyup", 20),
        ev("keydown", 100),
        ev("keyup", 150),
      ]),
    ).toBe(0);
  });

  it("2回の間に別のキーを押したら数えない", () => {
    expect(
      fires([
        ev("keydown", 0),
        ev("keyup", 10),
        ev("keydown", 20, { key: "a" }),
        ev("keydown", 30),
        ev("keyup", 40),
      ]),
    ).toBe(0);
  });

  it("押し続けたときの繰り返しは2回目に数えない", () => {
    expect(fires([ev("keydown", 0), ev("keydown", 30, { repeat: true }), ev("keyup", 60)])).toBe(0);
  });

  it("変換中・文字を打つ欄の中・ほかの修飾キーと一緒なら数えない", () => {
    const withCtrl = { modifiers: { ...NONE, shift: true, ctrl: true } };
    const withCommand = { modifiers: { ...NONE, shift: true, meta: true } };
    for (const over of [{ ignored: true }, withCtrl, withCommand]) {
      expect(
        fires([ev("keydown", 0), ev("keyup", 10), ev("keydown", 20, over), ev("keyup", 30, over)]),
      ).toBe(0);
    }
  });

  it("3回続けて押しても、開くのは2回目を離したときの1回", () => {
    expect(
      fires([
        ev("keydown", 0),
        ev("keyup", 10),
        ev("keydown", 20),
        ev("keyup", 30),
        ev("keydown", 40),
        ev("keyup", 50),
      ]),
    ).toBe(1);
  });
});

describe("ほかの修飾キーの2回押し", () => {
  const press = (key: string, held: keyof typeof NONE, from: number): ModifierKeyEvent[] => [
    ev("keydown", from, { key, modifiers: { ...NONE, [held]: true } }),
    ev("keyup", from + 10, { key, modifiers: NONE }),
  ];

  it("Ctrl と Alt も、どの修飾キーを2回押したかを返す", () => {
    expect(detected([...press("Control", "ctrl", 0), ...press("Control", "ctrl", 100)])).toEqual([
      "ctrl",
    ]);
    expect(detected([...press("Alt", "alt", 0), ...press("Alt", "alt", 100)])).toEqual(["alt"]);
  });

  it("⌘ は数えない", () => {
    expect(fires([...press("Meta", "meta", 0), ...press("Meta", "meta", 100)])).toBe(0);
  });

  it("1回目と2回目で違う修飾キーなら数えない", () => {
    expect(fires([...press("Shift", "shift", 0), ...press("Control", "ctrl", 100)])).toBe(0);
  });
});
