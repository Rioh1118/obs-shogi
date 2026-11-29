import { describe, expect, it } from "vitest";
import { DOUBLE_SHIFT_WINDOW_MS, DoubleShiftDetector, type ShiftKeyEvent } from "../doubleShift";

const ev = (
  type: ShiftKeyEvent["type"],
  timeStamp: number,
  over: Partial<ShiftKeyEvent> = {},
): ShiftKeyEvent => ({
  type,
  key: "Shift",
  repeat: false,
  otherModifier: false,
  ignored: false,
  timeStamp,
  ...over,
});

/** 出来事を順に渡し、`true` を返した回数を数える */
function fires(events: ShiftKeyEvent[]): number {
  const d = new DoubleShiftDetector();
  return events.filter((e) => d.feed(e)).length;
}

describe("DoubleShiftDetector", () => {
  it("1回目を離してから上限の時間内に2回目を離すと、1回だけ開く", () => {
    expect(fires([ev("keydown", 0), ev("keyup", 50), ev("keydown", 150), ev("keyup", 200)])).toBe(
      1,
    );
  });

  it("上限ちょうどまでは開き、超えたら開かない", () => {
    const at = (gap: number) =>
      fires([ev("keydown", 0), ev("keyup", 10), ev("keydown", 20), ev("keyup", 10 + gap)]);
    expect(at(DOUBLE_SHIFT_WINDOW_MS)).toBe(1);
    expect(at(DOUBLE_SHIFT_WINDOW_MS + 1)).toBe(0);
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
    for (const over of [{ ignored: true }, { otherModifier: true }]) {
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
