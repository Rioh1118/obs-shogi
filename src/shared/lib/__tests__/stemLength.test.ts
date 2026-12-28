import { describe, expect, test } from "vitest";
import { stemLength } from "@/shared/lib/path";

describe("stemLength", () => {
  test.each([
    ["角換わり.kif", 4],
    ["第1局.2026.csa", 8],
    ["メモ", 2],
    [".gitkeep", 8],
    ["", 0],
    ["末尾.", 2],
  ])("%s は %i 字", (name, length) => {
    expect(stemLength(name)).toBe(length);
  });
});
