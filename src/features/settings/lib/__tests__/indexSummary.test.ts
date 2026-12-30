import { describe, expect, test } from "vitest";
import { indexSummary } from "@/features/settings/lib/indexSummary";

const INDEX = { totalFiles: 1300, indexedFiles: 1300, dirtyCount: 0, scanFailed: false };

describe("indexSummary", () => {
  test.each([
    [{}, "1,300件の棋譜の全部を検索できます。反映を待っている棋譜はありません。"],
    [
      { indexedFiles: 1200, dirtyCount: 2 },
      "1,300件の棋譜のうち、1,200件を検索できます。2件の棋譜が、反映を待っています。",
    ],
    [
      { scanFailed: true },
      "1,300件の棋譜の全部を検索できます。反映を待っている棋譜の件数は、確認できていません。",
    ],
  ])("%o", (patch, text) => {
    expect(indexSummary({ ...INDEX, ...patch })).toBe(text);
  });
});
