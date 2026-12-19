import { describe, expect, test } from "vitest";
import { isUsableFork, isValidJKFSpecial, type JKFMove } from "@/entities/kifu/model/jkf";

describe("isUsableFork", () => {
  // 変化の検査。ここを通った fork は「先頭の手がある」ことを前提に扱われる
  // （branchEdit の privatizeHead が `{ ...fork[0] }` を作る）。
  test("先頭に手があれば使える", () => {
    expect(isUsableFork([{ comments: ["f"] }] as JKFMove[])).toBe(true);
  });

  test("undefined は使えない", () => {
    expect(isUsableFork(undefined)).toBe(false);
  });

  // 空の変化を素通しすると、指し手も special も持たない手を捏造して棋譜に書き戻す
  test("空配列は使えない", () => {
    expect(isUsableFork([])).toBe(false);
  });

  test("先頭が欠けていれば使えない", () => {
    expect(isUsableFork([null as unknown as JKFMove])).toBe(false);
  });
});

describe("isValidJKFSpecial", () => {
  test("JKF の special はそのまま通る", () => {
    expect(isValidJKFSpecial("TORYO")).toBe(true);
    expect(isValidJKFSpecial("CHUDAN")).toBe(true);
  });

  test("知らない文字列は通さない", () => {
    expect(isValidJKFSpecial("NOPE")).toBe(false);
    expect(isValidJKFSpecial("")).toBe(false);
  });
});
