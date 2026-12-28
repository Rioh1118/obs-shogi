import { describe, expect, test } from "vitest";
import { isUsableFork, type JKFMove } from "@/entities/kifu/model/jkf";

describe("isUsableFork", () => {
  test("先頭に手があれば使える", () => {
    expect(isUsableFork([{ comments: ["f"] }] as JKFMove[])).toBe(true);
  });

  test("undefined は使えない", () => {
    expect(isUsableFork(undefined)).toBe(false);
  });

  test("空配列は使えない", () => {
    expect(isUsableFork([])).toBe(false);
  });

  test("先頭が欠けていれば使えない", () => {
    expect(isUsableFork([null as unknown as JKFMove])).toBe(false);
  });
});
