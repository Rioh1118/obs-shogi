import { describe, expect, test } from "vitest";

import { isAppendOnlyContinuation } from "@/shared/lib/appendOnly";

const a = { v: "a" };
const b = { v: "b" };
const c = { v: "c" };

describe("isAppendOnlyContinuation", () => {
  test("まだ何も見ていなければ、いつでも続きから足せる", () => {
    expect(isAppendOnlyContinuation([a, b], 0, null)).toBe(true);
    expect(isAppendOnlyContinuation([], 0, null)).toBe(true);
  });

  test("見たところまでが先頭と一致していれば足せる", () => {
    expect(isAppendOnlyContinuation([a, b, c], 2, b)).toBe(true);
  });

  test("同じ長さのまま止まっていても足せる（新着ぶんが0件）", () => {
    expect(isAppendOnlyContinuation([a, b], 2, b)).toBe(true);
  });

  test("実体が入れ替わったら足せない", () => {
    expect(isAppendOnlyContinuation([a, { v: "b" }, c], 2, b)).toBe(false);
  });

  test("縮んだら足せない", () => {
    expect(isAppendOnlyContinuation([a], 2, b)).toBe(false);
  });

  test("中間だけが差し替わったのは見抜けない（見ているのは末尾の1つだけ）", () => {
    expect(isAppendOnlyContinuation([{ v: "a" }, b, c], 2, b)).toBe(true);
  });
});
