import { describe, expect, test } from "vitest";
import type { ClocksView } from "@/entities/game-session/api/rust-types";
import {
  clockDisplay,
  formatClock,
  speakClock,
  tickIntervalMs,
} from "@/entities/game-session/lib/clock";

/** `design-system/design_system/components/clock.md` の表示と状態 */

const NOW = 1_000_000;

function clocks(running: ClocksView["running"]): ClocksView {
  return {
    black: { mainMs: 60_000, byoyomiMs: 30_000 },
    white: { mainMs: 120_000, byoyomiMs: 30_000 },
    running,
  };
}

describe("formatClock", () => {
  test("1時間未満は M:SS、以上は H:MM:SS", () => {
    expect(formatClock(252_000)).toBe("4:12");
    expect(formatClock(3_600_000)).toBe("1:00:00");
    expect(formatClock(3_725_000)).toBe("1:02:05");
  });

  test("切り上げる。0:00 は本当に 0 のときだけ", () => {
    expect(formatClock(1)).toBe("0:01");
    expect(formatClock(999)).toBe("0:01");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(-5)).toBe("0:00");
  });
});

test("読み上げは単位を添え、表示と同じく切り上げる", () => {
  expect(speakClock(252_000)).toBe("4分12秒");
  expect(speakClock(29_001)).toBe("30秒");
  expect(speakClock(3_605_000)).toBe("1時間0分5秒");
});

describe("clockDisplay", () => {
  test("止まっている側は届いた値のまま、動いていない", () => {
    const shown = clockDisplay(clocks(null), "black", NOW);
    expect(shown).toEqual({ mainMs: 60_000, byoyomiMs: 30_000, running: false, urgent: false });
  });

  test("動いている側は尽きる時刻から引く。相手の側は止まっている", () => {
    const view = clocks({ side: "black", mainZeroAt: NOW + 40_000, byoyomiZeroAt: NOW + 70_000 });
    expect(clockDisplay(view, "black", NOW)).toEqual({
      mainMs: 40_000,
      byoyomiMs: 30_000,
      running: true,
      urgent: false,
    });
    expect(clockDisplay(view, "white", NOW).running).toBe(false);
  });

  test("秒読みは設定値より大きく出さず、尽きた後は 0", () => {
    const view = clocks({ side: "black", mainZeroAt: NOW - 1, byoyomiZeroAt: NOW + 50_000 });
    expect(clockDisplay(view, "black", NOW).byoyomiMs).toBe(30_000);
    expect(clockDisplay(view, "black", NOW + 60_000).byoyomiMs).toBe(0);
  });

  test("持ち時間と秒読みの残りの和が10秒以下で動いていれば urgent", () => {
    const view = clocks({ side: "black", mainZeroAt: NOW - 1, byoyomiZeroAt: NOW + 10_000 });
    expect(clockDisplay(view, "black", NOW).urgent).toBe(true);
    expect(clockDisplay(view, "black", NOW - 1).urgent).toBe(false);
  });
});

test("動いている時計があるときだけ1秒ごとに描き直す", () => {
  expect(tickIntervalMs(null)).toBeNull();
  expect(tickIntervalMs(clocks(null))).toBeNull();
  expect(tickIntervalMs(clocks({ side: "white", mainZeroAt: NOW, byoyomiZeroAt: NOW }))).toBe(1000);
});
