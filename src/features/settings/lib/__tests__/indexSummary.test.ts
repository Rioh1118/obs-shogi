import { describe, expect, test } from "vitest";
import type { IndexState } from "@/shared/api/wire.gen";
import { indexSummary } from "@/features/settings/lib/indexSummary";

const INDEX = {
  state: "Ready" as IndexState,
  totalFiles: 1300,
  indexedFiles: 1300,
  dirtyCount: 0,
  scanFailed: false,
};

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

  test.each(["Empty", "Restoring", "Building"] as const)(
    "索引が %s で件数が届いていない間は、全部を検索できると書かない",
    (state) => {
      const empty = { ...INDEX, state, totalFiles: 0, indexedFiles: 0 };
      expect(indexSummary({ ...empty, scanFailed: state === "Empty" })).toBe(
        "今は、局面を検索できません。",
      );
    },
  );

  test("棋譜がないワークスペースでは、0件と書く", () => {
    expect(indexSummary({ ...INDEX, totalFiles: 0, indexedFiles: 0 })).toContain("0件の棋譜");
  });
});
