import { describe, expect, test } from "vitest";
import { clockFace } from "@/widgets/game-clock/lib/clockFace";

const shown = (mainMs: number, byoyomiMs: number) => ({
  mainMs,
  byoyomiMs,
  running: false,
  urgent: false,
});

describe("時計の文字盤", () => {
  test("値が届く前は — だけを出す", () => {
    expect(clockFace(null, true)).toEqual({
      main: "—",
      mainLabel: null,
      byoyomi: null,
      hours: false,
    });
  });

  test("持ち時間が残っている間は持ち時間を大きく出し、秒読みを添える", () => {
    expect(clockFace(shown(252_000, 30_000), true)).toEqual({
      main: "4:12",
      mainLabel: null,
      byoyomi: "0:30",
      hours: false,
    });
  });

  test("持ち時間を使い切ったら、秒読みを「秒読み」と添えて大きく出し、0:00 を残さない", () => {
    expect(clockFace(shown(0, 23_000), true)).toEqual({
      main: "0:23",
      mainLabel: "秒読み",
      byoyomi: null,
      hours: false,
    });
  });

  test("秒読みが無い対局では、持ち時間が 0 でも持ち時間を出す", () => {
    expect(clockFace(shown(0, 0), false)).toEqual({
      main: "0:00",
      mainLabel: null,
      byoyomi: null,
      hours: false,
    });
  });

  test("1時間以上は hours を立てる。小さくするのはこの表示だけで、残り10秒以下の数字は大きいまま", () => {
    expect(clockFace(shown(5_320_000, 0), false)).toMatchObject({ main: "1:28:40", hours: true });
    expect(clockFace(shown(3_599_000, 0), false).hours).toBe(false);
  });

  test("持ち時間が1ミリ秒でも残っていれば、持ち時間を大きく出す", () => {
    expect(clockFace(shown(1, 30_000), true).mainLabel).toBeNull();
  });
});
