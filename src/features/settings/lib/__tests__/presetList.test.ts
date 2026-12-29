import { describe, expect, test } from "vitest";
import { chunksOf, movedRow } from "@/features/settings/lib/presetList";

describe("movedRow", () => {
  test.each([
    ["ArrowDown", 0, 1],
    ["ArrowDown", 2, 2],
    ["ArrowUp", 2, 1],
    ["ArrowUp", 0, 0],
    ["Home", 2, 0],
    ["End", 0, 2],
  ] as const)("3行のうち、%s を %i 番目で押すと %i 番目へ動く", (key, at, to) => {
    expect(movedRow(at, 3, key)).toBe(to);
  });
});

test("chunksOf は、余りも1つのまとまりにする", () => {
  expect(chunksOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  expect(chunksOf([], 2)).toEqual([]);
});
