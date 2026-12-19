import { describe, expect, test } from "vitest";
import {
  DEFAULT_TIME_CONTROL,
  matchingChip,
  steppedTimeField,
  TIME_CHIPS,
  timeProblem,
  toTimeLimit,
  withTimeField,
  type TimeControl,
} from "@/widgets/game-start/lib/timeControl";

/** 仕様 `docs/spec/features/game-play.md` の「持ち時間の入力」と「断り」、AC-P7・AC-P8 */

const ZERO: TimeControl = {
  mainHours: "0",
  mainMinutes: "0",
  byoyomiSeconds: "0",
  incrementSeconds: "0",
};

describe("toTimeLimit", () => {
  test("時間と分を足して持ち時間にし、秒読みと加算は秒をミリ秒にする", () => {
    expect(
      toTimeLimit({
        mainHours: "1",
        mainMinutes: "30",
        byoyomiSeconds: "60",
        incrementSeconds: "0",
      }),
    ).toEqual({ mainMs: 5_400_000, byoyomiMs: 60_000, incrementMs: 0 });
  });

  test("空の欄は 0", () => {
    expect(
      toTimeLimit({ mainHours: "", mainMinutes: "", byoyomiSeconds: "", incrementSeconds: "5" }),
    ).toEqual({ mainMs: 0, byoyomiMs: 0, incrementMs: 5_000 });
  });

  test("既定は 1手30秒", () => {
    expect(toTimeLimit(DEFAULT_TIME_CONTROL)).toEqual({
      mainMs: 0,
      byoyomiMs: 30_000,
      incrementMs: 0,
    });
  });
});

describe("withTimeField", () => {
  test("全角の数字は半角にし、数字以外は落とす", () => {
    expect(withTimeField(ZERO, "mainHours", "１a2")?.mainHours).toBe("12");
  });

  test("分の欄には 60 以上を入れられない。59 は入る", () => {
    expect(withTimeField(ZERO, "mainMinutes", "60")).toBeNull();
    expect(withTimeField(ZERO, "mainMinutes", "59")?.mainMinutes).toBe("59");
  });

  test("秒読みに 0 でない値を入れると加算が 0 になる", () => {
    const withIncrement = { ...ZERO, incrementSeconds: "10" };
    expect(withTimeField(withIncrement, "byoyomiSeconds", "30")).toEqual({
      ...ZERO,
      byoyomiSeconds: "30",
      incrementSeconds: "0",
    });
  });

  test("加算に 0 でない値を入れると秒読みが 0 になる", () => {
    const withByoyomi = { ...ZERO, byoyomiSeconds: "30" };
    expect(withTimeField(withByoyomi, "incrementSeconds", "5")).toEqual({
      ...ZERO,
      byoyomiSeconds: "0",
      incrementSeconds: "5",
    });
  });

  test("秒読みを 0 にしても加算は変わらない", () => {
    const withIncrement = { ...ZERO, incrementSeconds: "10" };
    expect(withTimeField(withIncrement, "byoyomiSeconds", "0")?.incrementSeconds).toBe("10");
  });
});

describe("steppedTimeField", () => {
  test("1つ増やす・減らす。0 より下へは動かない", () => {
    expect(steppedTimeField(ZERO, "mainHours", 1)?.mainHours).toBe("1");
    expect(steppedTimeField(ZERO, "mainHours", -1)).toBeNull();
  });

  test("分の欄は 59 より上へ動かない", () => {
    expect(steppedTimeField({ ...ZERO, mainMinutes: "59" }, "mainMinutes", 1)).toBeNull();
  });

  test("増やしても秒読みと加算の排他を守る", () => {
    const withByoyomi = { ...ZERO, byoyomiSeconds: "30" };
    expect(steppedTimeField(withByoyomi, "incrementSeconds", 1)?.byoyomiSeconds).toBe("0");
  });
});

describe("timeProblem", () => {
  test("持ち時間・秒読み・加算が全部 0 なら断る", () => {
    expect(timeProblem(ZERO)).toBe("empty");
    expect(timeProblem({ ...ZERO, mainHours: "" })).toBe("empty");
  });

  test("どれか1つでも入っていれば通す", () => {
    expect(timeProblem({ ...ZERO, incrementSeconds: "1" })).toBeNull();
  });

  test("持ち時間 23時間59分に秒読み 86401 秒は、秒読みが24時間を超えるので断る（AC-P8）", () => {
    expect(
      timeProblem({
        mainHours: "23",
        mainMinutes: "59",
        byoyomiSeconds: "86401",
        incrementSeconds: "0",
      }),
    ).toBe("tooLong");
  });

  test("ちょうど24時間は通し、1秒でも超えたら断る", () => {
    expect(timeProblem({ ...ZERO, byoyomiSeconds: "86400" })).toBeNull();
    expect(timeProblem({ ...ZERO, mainHours: "24", mainMinutes: "1" })).toBe("tooLong");
  });

  test("数にならないほど長い桁も、上限で断る", () => {
    expect(timeProblem({ ...ZERO, byoyomiSeconds: "9".repeat(400) })).toBe("tooLong");
  });
});

describe("matchingChip", () => {
  test("どのチップも、自分の値で自分を指す", () => {
    for (const chip of TIME_CHIPS) expect(matchingChip(chip.value)).toBe(chip.id);
  });

  test("どのチップとも違えば null", () => {
    expect(matchingChip({ ...ZERO, mainMinutes: "7" })).toBeNull();
  });

  test("時間と分の分け方が違っても、同じ長さなら同じチップ", () => {
    expect(matchingChip({ ...ZERO, mainMinutes: "03" })).toBe("sudden3m");
  });
});
