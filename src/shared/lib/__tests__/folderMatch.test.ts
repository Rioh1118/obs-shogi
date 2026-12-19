import { describe, expect, test } from "vitest";
import { folderLabel, labelParts, matchFolder } from "@/shared/lib/folderMatch";
import { WORKSPACE_FOLDERS } from "@/shared/lib/__tests__/workspaceFolders";

/** 仕様 `save-folder.md` の「選び方」と AC-F9・AC-F10 */

const labels = WORKSPACE_FOLDERS.map((dir) => `/${dir}`);
const hits = (query: string) => labels.filter((label) => matchFolder(query, label) !== null);

describe("matchFolder", () => {
  test("見本は 97 件", () => {
    expect(labels).toHaveLength(97);
  });

  test("「2026/12」は 将棋ウォーズ/2026/12 だけに当たる（AC-F9）", () => {
    expect(hits("2026/12")).toEqual(["/将棋ウォーズ/2026/12"]);
  });

  test("「ウォ 12」は語の全部を含む 7 件に当たる（AC-F9）", () => {
    expect(hits("ウォ 12")).toHaveLength(7);
    expect(hits("ウォ　12")).toHaveLength(7);
  });

  test("何も打っていなければ全部に当たり、当たった所は無い", () => {
    expect(hits("")).toHaveLength(97);
    expect(matchFolder("  ", "/研究")).toEqual([]);
  });

  test("全角の数字と英字、大文字は、半角・小文字と同じに当たる（AC-F10）", () => {
    expect(matchFolder("２０２６", "/将棋ウォーズ/2026")).not.toBeNull();
    expect(matchFolder("kif", "/KIF")).not.toBeNull();
  });

  test("NFD で書かれた名前にも NFC で打った語が当たる（AC-F10）", () => {
    const nfd = "/プロ".normalize("NFD");
    expect(nfd).not.toBe("/プロ");
    expect(matchFolder("プロ", nfd)).not.toBeNull();
  });

  test("半角カナの濁点つきの名前に、全角でも半角でも当たる（AC-F10）", () => {
    expect(matchFolder("ガイド", "/ｶﾞｲﾄﾞ")).toEqual([[1, 6]]);
    expect(matchFolder("ｶﾞ", "/ｶﾞｲﾄﾞ")).toEqual([[1, 3]]);
  });

  test("/ と \\ は同じ字とみなす（AC-F10）", () => {
    expect(matchFolder("2026/12", "\\将棋ウォーズ\\2026\\12")).not.toBeNull();
  });

  test("ひらがなとカタカナはそろえない", () => {
    expect(matchFolder("うぉ", "/将棋ウォーズ")).toBeNull();
  });

  test("当たった所を元の文字の位置で返す", () => {
    expect(matchFolder("2026", "/将棋ウォーズ/2026/12")).toEqual([[8, 12]]);
    expect(matchFolder("12 ウォ", "/将棋ウォーズ/2026/12")).toEqual([
      [13, 15],
      [3, 5],
    ]);
  });

  test("NFD の名前では、当たった所が結合文字まで届く", () => {
    const nfd = "/プロ".normalize("NFD");
    expect(matchFolder("プ", nfd)).toEqual([[1, 3]]);
  });
});

describe("labelParts", () => {
  test("親の部分と最後の名前、当たった所で切る", () => {
    expect(labelParts("/研究/角換わり", 4, [[1, 3]])).toEqual([
      { text: "/", parent: true, hit: false },
      { text: "研究", parent: true, hit: true },
      { text: "/", parent: true, hit: false },
      { text: "角換わり", parent: false, hit: false },
    ]);
  });

  test("当たった所が無ければ、親と名前の2つ", () => {
    expect(labelParts("/研究", 1, [])).toEqual([
      { text: "/", parent: true, hit: false },
      { text: "研究", parent: false, hit: false },
    ]);
  });
});

describe("folderLabel", () => {
  test("区切りの字から書く。ワークスペース自身は区切りの字1つ", () => {
    expect(folderLabel("将棋ウォーズ/2026/12", "/")).toBe("/将棋ウォーズ/2026/12");
    expect(folderLabel("将棋ウォーズ/2026/12", "\\")).toBe("\\将棋ウォーズ\\2026\\12");
    expect(folderLabel("", "\\")).toBe("\\");
  });
});
