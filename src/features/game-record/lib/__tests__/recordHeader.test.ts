import { describe, expect, test } from "vitest";
import { recordHeaderFields, timeControlLabel } from "@/features/game-record/lib/recordHeader";

/** 仕様 `docs/spec/features/game-play.md` の「`持ち時間` の書き方」と AC-P17 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const limit = (mainMs: number, byoyomiMs: number, incrementMs: number) => ({
  mainMs,
  byoyomiMs,
  incrementMs,
});

describe("timeControlLabel", () => {
  test.each([
    [limit(3 * MINUTE, 0, 0), "3分切れ負け"],
    [limit(10 * MINUTE, 30 * SECOND, 0), "10分+秒読み30秒"],
    [limit(0, 30 * SECOND, 0), "1手30秒"],
    [limit(MINUTE, 0, 10 * SECOND), "1分+加算10秒"],
    [limit(0, 0, 10 * SECOND), "加算10秒"],
    [limit(HOUR + 30 * MINUTE, 60 * SECOND, 0), "1時間30分+秒読み60秒"],
  ])("仕様の表の行: %o は %s", (time, expected) => {
    expect(timeControlLabel(time, time)).toBe(expected);
  });

  test("先後で違えば両方を書く", () => {
    expect(timeControlLabel(limit(10 * MINUTE, 0, 0), limit(5 * MINUTE, 0, 0))).toBe(
      "先手 10分切れ負け、後手 5分切れ負け",
    );
  });

  test("ちょうど1時間は分を書かない", () => {
    const time = limit(HOUR, 0, 0);
    expect(timeControlLabel(time, time)).toBe("1時間切れ負け");
  });
});

describe("recordHeaderFields", () => {
  const settings = {
    black: { kind: "human", name: "" },
    white: { kind: "engine", name: "YaneuraOu", enginePath: "/e/engine" },
    blackTime: limit(0, 30 * SECOND, 0),
    whiteTime: limit(0, 30 * SECOND, 0),
    startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
  } as const;

  test("対局者の名前・開始日時・持ち時間を書く。名前が空なら欄ごと書かない", () => {
    expect(recordHeaderFields(settings, new Date(2027, 0, 2, 3, 4, 5))).toEqual({
      後手: "YaneuraOu",
      開始日時: "2027/01/02 03:04:05",
      持ち時間: "1手30秒",
    });
  });
});
