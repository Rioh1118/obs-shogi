import { describe, expect, test } from "vitest";
import {
  applyKifuHeaderChanges,
  type KifuHeaderValues,
} from "@/entities/kifu/lib/kifuHeaderFields";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { gameInfoOf } from "@/entities/kifu-headers";
import {
  CSA_TIME_LIMIT_REFUSAL,
  DATE_TIME_REFUSAL,
  checkHeaderInput,
  dateTimeToWrite,
  hasHeaderChanges,
  isCsaTimeLimit,
} from "@/features/edit-kifu-header/lib/headerInput";

const EMPTY: KifuHeaderValues = {
  sente: "",
  senteShort: "",
  gote: "",
  goteShort: "",
  event: "",
  title: "",
  opening: "",
  startTime: "",
  endTime: "",
  timeLimit: "",
  place: "",
};
const values = (v: Partial<KifuHeaderValues>): KifuHeaderValues => ({ ...EMPTY, ...v });

describe("dateTimeToWrite", () => {
  test.each([
    ["2024/8/31", "2024/08/31"],
    ["2024-08-31", "2024/08/31"],
    ["2024/8/31 9:05", "2024/08/31 09:05:00"],
    ["2024/08/31 10:00:30", "2024/08/31 10:00:30"],
    ["  2024/02/29  ", "2024/02/29"],
    ["2024/08/31 23:59:59", "2024/08/31 23:59:59"],
  ])("%s は %s と書く", (input, written) => {
    expect(dateTimeToWrite(input)).toBe(written);
  });

  test.each([
    "8月31日",
    "2024年8月31日(土)",
    "2024/08-31",
    "24/08/31",
    "2024/13/01",
    "2023/02/29",
    "2024/08/31 24:00",
    "2024/08/31 10:60",
    "2024/08/31 10:00:60",
    "2024/08/31 10:5",
    "2024/08/31  10:00",
    "2024/08/31T10:00",
  ])("%s は受けない", (input) => {
    expect(dateTimeToWrite(input)).toBeNull();
  });
});

test.each([
  ["駒落ちで先手と下手の両方", { 先手: "甲", 下手: "乙", 後手: "丙", 上手: "丁" }],
  ["駒落ちで下手だけ", { 下手: "乙", 上手: "丁" }],
  ["駒落ちで対局者の欄が無い", {}],
])("%s: ダイアログで直した対局者名で、棋譜検索に当たる", (_, header) => {
  const record = { header, initial: { preset: "KY" }, moves: [{}] } as JKFData;

  const written = applyKifuHeaderChanges(record, { sente: "新しい先", gote: "新しい後" });
  const info = gameInfoOf(Object.entries(written));

  expect([info.sente, info.gote]).toEqual(["新しい先", "新しい後"]);
});

test("書いた日時を、棋譜検索は対局日として読む（AC-M12）", () => {
  const written = dateTimeToWrite("2024/8/31 9:05");

  expect(written).not.toBeNull();
  expect(gameInfoOf([["開始日時", written ?? ""]]).date).toBe("2024/08/31");
});

describe("isCsaTimeLimit", () => {
  test.each(["06:00+60", "6:00+0", "120:30+10"])("%s は CSA の持ち時間の形", (input) => {
    expect(isCsaTimeLimit(input)).toBe(true);
  });

  test.each(["各6時間", "06:0+60", "06:00", "06:00+", ":00+60", "06:00+60秒"])(
    "%s は CSA の持ち時間の形でない",
    (input) => {
      expect(isCsaTimeLimit(input)).toBe(false);
    },
  );
});

describe("hasHeaderChanges", () => {
  test("前後の空白と、日時の書き方の違いは変えていない", () => {
    const opened = values({ event: "竜王戦", startTime: "2024/08/31 10:00:00" });
    expect(
      hasHeaderChanges(opened, values({ event: "竜王戦 ", startTime: "2024/8/31 10:00" })),
    ).toBe(false);
  });

  test("空白だけの欄は空と同じ", () => {
    expect(hasHeaderChanges(values({}), values({ place: "   " }))).toBe(false);
  });

  test("値を変えたら変えた", () => {
    expect(hasHeaderChanges(values({ event: "竜王戦" }), values({ event: "名人戦" }))).toBe(true);
  });
});

describe("checkHeaderInput", () => {
  test("変えた欄だけを書く値にする", () => {
    const opened = values({ sente: "甲", startTime: "2024年8月31日(土)" });
    const current = values({ sente: "甲", startTime: "2024年8月31日(土)", event: " 竜王戦 " });
    expect(checkHeaderInput(opened, current, false)).toEqual({
      changes: { event: "竜王戦" },
      refusals: [],
    });
  });

  test("日時は書く形にして書く", () => {
    expect(checkHeaderInput(values({}), values({ startTime: "2024/8/31 9:05" }), false)).toEqual({
      changes: { startTime: "2024/08/31 09:05:00" },
      refusals: [],
    });
  });

  test("受けない日時は断り、書かない", () => {
    expect(checkHeaderInput(values({}), values({ startTime: "8月31日" }), false)).toEqual({
      changes: {},
      refusals: [["startTime", DATE_TIME_REFUSAL]],
    });
  });

  test("空にした欄は断らず、外す", () => {
    expect(
      checkHeaderInput(values({ endTime: "2024年8月31日" }), values({ endTime: " " }), false),
    ).toEqual({ changes: { endTime: "" }, refusals: [] });
  });

  test("CSA の棋譜では、形の合わない持ち時間を断る", () => {
    expect(checkHeaderInput(values({}), values({ timeLimit: "各6時間" }), true)).toEqual({
      changes: {},
      refusals: [["timeLimit", CSA_TIME_LIMIT_REFUSAL]],
    });
    expect(checkHeaderInput(values({}), values({ timeLimit: "06:00+60" }), true).changes).toEqual({
      timeLimit: "06:00+60",
    });
  });

  test("CSA でない棋譜では、持ち時間は何でも書く", () => {
    expect(checkHeaderInput(values({}), values({ timeLimit: "各6時間" }), false).changes).toEqual({
      timeLimit: "各6時間",
    });
  });

  test("断りは画面の上から並べる", () => {
    const current = values({ timeLimit: "各6時間", startTime: "x", endTime: "y" });
    expect(checkHeaderInput(values({}), current, true).refusals.map(([f]) => f)).toEqual([
      "startTime",
      "endTime",
      "timeLimit",
    ]);
  });
});
