import { describe, expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { applyKifuHeaderChanges, readKifuHeaderFields } from "@/entities/kifu/lib/kifuHeaderFields";
import { playerNames } from "@/entities/kifu/lib/playerNames";

const jkf = (header: Record<string, string>, preset?: string): JKFData =>
  ({ header, initial: preset ? { preset } : undefined, moves: [{}] }) as JKFData;

describe("readKifuHeaderFields", () => {
  test("各欄にヘッダの値を入れ、値の無い欄は空にする", () => {
    const form = readKifuHeaderFields(
      jkf({
        先手: "先手の人",
        後手省略名: "後",
        棋戦: "竜王戦",
        開始日時: "2024年8月31日(土)",
        場所: "東京",
      }),
    );
    expect(form.values).toEqual({
      sente: "先手の人",
      senteShort: "",
      gote: "",
      goteShort: "後",
      event: "竜王戦",
      title: "",
      opening: "",
      startTime: "2024年8月31日(土)",
      endTime: "",
      timeLimit: "",
      place: "東京",
    });
    expect(form.handicap).toBe(false);
  });

  test("平手でない手合割を駒落ちとし、`下手` `上手` を対局者の欄に出す", () => {
    const form = readKifuHeaderFields(jkf({ 下手: "下手の人", 上手: "上手の人" }, "KY"));
    expect(form.handicap).toBe(true);
    expect(form.values.sente).toBe("下手の人");
    expect(form.values.gote).toBe("上手の人");
  });

  test("平手と任意の局面は駒落ちでない", () => {
    expect(readKifuHeaderFields(jkf({}, "HIRATE")).handicap).toBe(false);
    expect(readKifuHeaderFields(jkf({}, "OTHER")).handicap).toBe(false);
    expect(readKifuHeaderFields(jkf({})).handicap).toBe(false);
  });

  test("平手の棋譜でも、`先手` が無ければ `下手` の値を出す", () => {
    expect(readKifuHeaderFields(jkf({ 下手: "下手の人" })).values.sente).toBe("下手の人");
  });

  test("`先手` と `下手` の両方があれば、駒落ちでも `先手` を出し、`下手` をそのほかの欄に出す", () => {
    const form = readKifuHeaderFields(jkf({ 先手: "先手の人", 下手: "下手の人" }, "KA"));
    expect(form.values.sente).toBe("先手の人");
    expect(form.otherFields).toEqual([["下手", "下手の人"]]);
  });

  test("欄に無いヘッダの欄を、値のあるものだけヘッダの順でそのほかの欄に出す", () => {
    const form = readKifuHeaderFields(
      jkf({ 備考: "研究会", 先手: "甲", tags: "研究,角換わり", note: "  ", 記録係: "乙" }),
    );
    expect(form.otherFields).toEqual([
      ["備考", "研究会"],
      ["記録係", "乙"],
    ]);
  });

  test("`tags` をカンマで割ってタグにし、そのほかの欄に出さない（AC-M26）", () => {
    const form = readKifuHeaderFields(jkf({ tags: " 研究, 角換わり,,研究 " }));
    expect(form.tags).toEqual(["研究", "角換わり"]);
    expect(form.otherFields).toEqual([]);
  });

  test("`tags` が無ければタグは空", () => {
    expect(readKifuHeaderFields(jkf({ 先手: "甲" })).tags).toEqual([]);
  });
});

describe("applyKifuHeaderChanges", () => {
  test("変えた欄だけを当て、ほかの欄は名前も値も変えない", () => {
    const before = jkf({ 先手: "甲", 開始日時: "2024年8月31日(土)", tags: "研究", 備考: "メモ" });
    expect(applyKifuHeaderChanges(before, { event: "竜王戦" })).toEqual({
      先手: "甲",
      開始日時: "2024年8月31日(土)",
      tags: "研究",
      備考: "メモ",
      棋戦: "竜王戦",
    });
    expect(before.header).not.toHaveProperty("棋戦");
  });

  test("タグはカンマで空白を挟まずにつないで書く（AC-M27）", () => {
    expect(
      applyKifuHeaderChanges(jkf({ 先手: "甲", tags: "研究" }), { tags: ["研究", "腰掛け銀"] }),
    ).toEqual({ 先手: "甲", tags: "研究,腰掛け銀" });
  });

  test("タグを全部外したら `tags` をヘッダから外し、渡さなければ触らない（AC-M28、AC-M31）", () => {
    expect(applyKifuHeaderChanges(jkf({ 先手: "甲", tags: "研究" }), { tags: [] })).toEqual({
      先手: "甲",
    });
    expect(applyKifuHeaderChanges(jkf({ tags: "研究, 角換わり" }), { event: "竜王戦" })).toEqual({
      tags: "研究, 角換わり",
      棋戦: "竜王戦",
    });
  });

  test("空にした欄はヘッダから外す", () => {
    expect(applyKifuHeaderChanges(jkf({ 先手: "甲", 戦型: "矢倉" }), { opening: "" })).toEqual({
      先手: "甲",
    });
  });

  test("対局者は、棋譜が持っている欄に書く", () => {
    expect(applyKifuHeaderChanges(jkf({ 下手: "甲" }), { sente: "乙" })).toEqual({ 下手: "乙" });
    expect(applyKifuHeaderChanges(jkf({ 先手: "甲" }, "KY"), { sente: "乙" })).toEqual({
      先手: "乙",
    });
  });

  test("対局者の欄が無ければ、駒落ちでは `下手` `上手`、ほかでは `先手` `後手` に書く", () => {
    expect(applyKifuHeaderChanges(jkf({}, "HI"), { sente: "甲", gote: "乙" })).toEqual({
      下手: "甲",
      上手: "乙",
    });
    expect(applyKifuHeaderChanges(jkf({}), { sente: "甲", gote: "乙" })).toEqual({
      先手: "甲",
      後手: "乙",
    });
  });

  test("省略名は駒落ちでも `先手省略名` `後手省略名` に書く", () => {
    expect(applyKifuHeaderChanges(jkf({}, "KY"), { senteShort: "甲", goteShort: "乙" })).toEqual({
      先手省略名: "甲",
      後手省略名: "乙",
    });
  });
});

/**
 * ダイアログで直した名前は、盤とヘッダの題（`playerNames`）に出なければならない（AC-M7）。
 * 対局者の欄を別々に選んでいたとき、両方の欄を持つ駒落ちの棋譜で、直した名前が盤に出なかった
 */
describe("ダイアログと盤の対局者名", () => {
  test.each([
    ["平手で先手と下手の両方", jkf({ 先手: "甲", 下手: "乙", 後手: "丙", 上手: "丁" })],
    ["駒落ちで先手と下手の両方", jkf({ 先手: "甲", 下手: "乙", 後手: "丙", 上手: "丁" }, "KY")],
    ["駒落ちで先手だけ", jkf({ 先手: "甲", 後手: "丙" }, "KY")],
    ["平手で下手だけ", jkf({ 下手: "乙", 上手: "丁" })],
  ])("%s: 出す名前が同じで、直した名前が盤に出る", (_, record) => {
    const { values } = readKifuHeaderFields(record);
    expect(playerNames(record)).toEqual({ sente: values.sente, gote: values.gote });

    const header = applyKifuHeaderChanges(record, { sente: "新しい先", gote: "新しい後" });
    expect(playerNames({ ...record, header })).toEqual({ sente: "新しい先", gote: "新しい後" });
  });
});
