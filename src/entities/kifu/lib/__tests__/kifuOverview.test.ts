import { describe, expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { kifuOverview } from "@/entities/kifu/lib/kifuOverview";

const jkf = (header: Record<string, string>, initial?: JKFData["initial"]): JKFData =>
  ({ header, initial, moves: [{}] }) as JKFData;

const valueOf = (facts: { label: string; value: string }[], label: string) =>
  facts.find((f) => f.label === label)?.value;

describe("kifuOverview", () => {
  test("対局者・棋戦・開始日時は、無くても行を残す", () => {
    const facts = kifuOverview(jkf({}));

    expect(valueOf(facts, "先手")).toBe("—");
    expect(valueOf(facts, "後手")).toBe("—");
    expect(valueOf(facts, "棋戦")).toBe("—");
    expect(valueOf(facts, "開始日時")).toBe("—");
  });

  test("空白だけの欄は無いものとして扱う", () => {
    expect(valueOf(kifuOverview(jkf({ 棋戦: "   " })), "棋戦")).toBe("—");
  });

  test("5つの欄だけを返す。`header` にあるほかの欄は返さない", () => {
    const facts = kifuOverview(
      jkf({ 先手: "甲", 持ち時間: "各9時間", 手合割: "平手", note: "メモ" }),
    );
    expect(facts.map((f) => f.label)).toEqual(["先手", "後手", "棋戦", "開始日時", "手合割"]);
  });

  test("駒落ちの対局者は「先手」「後手」の行に出す", () => {
    const facts = kifuOverview(jkf({ 下手: "下手の人", 上手: "上手の人" }));
    expect(valueOf(facts, "先手")).toBe("下手の人");
    expect(valueOf(facts, "後手")).toBe("上手の人");
  });

  test("初期局面は `initial` から名乗る。ヘッダの文字列を信じない", () => {
    const facts = kifuOverview(jkf({ 手合割: "平手" }, { preset: "KY" }));

    expect(valueOf(facts, "手合割")).toBe("香落ち");
  });

  test("`initial` が無ければ平手（JKF の既定）", () => {
    expect(valueOf(kifuOverview(jkf({})), "手合割")).toBe("平手");
  });

  test("手合割として選ばせていない綴りは、局面そのものとして名乗る", () => {
    const facts = kifuOverview(jkf({}, { preset: "OTHER", data: undefined }));

    expect(valueOf(facts, "手合割")).toBe("この棋譜の局面");
  });
});
