import { describe, expect, test } from "vitest";
import {
  headerValue,
  isHandicap,
  playerHeaderKeys,
  playerNames,
} from "@/entities/kifu/lib/playerNames";
import type { JKFData } from "@/entities/kifu/model/jkf";

/**
 * **欄名と「欠けている」の判定を1箇所に持つ。**
 *
 * 読む側に散らすと、同じ棋譜について画面ごとに違う答えが出る。実際に
 * 空白だけの欄をヘッダは「無い」、盤は「空文字」として扱っていて、
 * 片方は「先手」、もう片方は `—` を出していた。
 */
const of = (header: Record<string, string>) => ({ header, moves: [{}] }) as unknown as JKFData;
const handicapped = (header: Record<string, string>) =>
  ({ header, initial: { preset: "KY" }, moves: [{}] }) as unknown as JKFData;

describe("playerNames", () => {
  test("両方の名前を返す", () => {
    expect(playerNames(of({ 先手: "藤井", 後手: "羽生" }))).toEqual({
      sente: "藤井",
      gote: "羽生",
    });
  });

  test("前後の空白は落とす", () => {
    expect(playerNames(of({ 先手: "  藤井  " })).sente).toBe("藤井");
  });

  /** **これが2箇所で答えの割れていた入力。** 空白だけなら「無い」 */
  test("空白だけの欄は無いものとして扱う", () => {
    expect(playerNames(of({ 先手: "   ", 後手: "" }))).toEqual({ sente: null, gote: null });
  });

  test("駒落ちの棋譜は `下手` `上手` の欄を読む", () => {
    expect(playerNames(of({ 下手: "下手の人", 上手: "上手の人" }))).toEqual({
      sente: "下手の人",
      gote: "上手の人",
    });
  });

  test("`先手` と `下手` の両方に値があれば、駒落ちでも `先手` を読む（棋譜検索と同じ）", () => {
    const header = { 先手: "先手の人", 下手: "下手の人" };
    expect(playerNames(of(header)).sente).toBe("先手の人");
    expect(playerNames(handicapped(header)).sente).toBe("先手の人");
  });

  test("欄が無ければ null", () => {
    expect(playerNames(of({}))).toEqual({ sente: null, gote: null });
  });

  test("棋譜が無ければ null", () => {
    expect(playerNames(null)).toEqual({ sente: null, gote: null });
  });
});

describe("headerValue", () => {
  test("前後の空白を落として返す", () => {
    expect(headerValue({ 棋戦: "  竜王戦 " }, "棋戦")).toBe("竜王戦");
  });

  test("欄が無いときと空白だけのときは null", () => {
    expect(headerValue({}, "棋戦")).toBeNull();
    expect(headerValue({ 棋戦: "   " }, "棋戦")).toBeNull();
  });
});

describe("isHandicap", () => {
  test.each([
    [undefined, false],
    ["HIRATE", false],
    ["OTHER", false],
    ["KY", true],
    ["2", true],
  ])("開始局面が %s なら %s", (preset, expected) => {
    const jkf = { header: {}, initial: preset ? { preset } : undefined, moves: [{}] };
    expect(isHandicap(jkf as unknown as JKFData)).toBe(expected);
  });
});

describe("playerHeaderKeys", () => {
  test("値のある方の欄を使う", () => {
    expect(playerHeaderKeys(of({ 下手: "甲", 後手: "乙" }))).toEqual({
      sente: "下手",
      gote: "後手",
    });
    expect(playerHeaderKeys(handicapped({ 先手: "甲", 上手: "乙" }))).toEqual({
      sente: "先手",
      gote: "上手",
    });
  });

  test("どちらにも値が無ければ、平手では先手・後手、駒落ちでは下手・上手", () => {
    expect(playerHeaderKeys(of({}))).toEqual({ sente: "先手", gote: "後手" });
    expect(playerHeaderKeys(handicapped({ 先手: " " }))).toEqual({ sente: "下手", gote: "上手" });
  });
});
