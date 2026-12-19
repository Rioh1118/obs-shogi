import { describe, expect, test } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree";
import { folderExists, folderOptions } from "@/widgets/game-start/lib/recordFolder";

/** 仕様 `docs/spec/features/game-play.md` の「記録先」と「断り」、AC-P10 */

const dir = (path: string, children: FileTreeNode[] = []): FileTreeNode => ({
  id: path,
  name: path.split("/").pop()!,
  path,
  isDirectory: true,
  children,
});

const TREE = dir("/w", [dir("/w/対局"), dir("/w/研究", [dir("/w/研究/角換わり")])]);

describe("folderOptions", () => {
  test("ツリーのフォルダを木の並びで。まだ無い 対局 は説明を添えて先頭に", () => {
    expect(folderOptions(dir("/w", [dir("/w/研究")]))).toEqual([
      { value: "対局", note: "最初の対局で作成します" },
      { value: "" },
      { value: "研究" },
    ]);
  });

  test("対局 があれば、ツリーの並びのまま説明を添えない", () => {
    expect(folderOptions(TREE).map((option) => option.value)).toEqual([
      "",
      "対局",
      "研究",
      "研究/角換わり",
    ]);
    expect(folderOptions(TREE).every((option) => option.note === undefined)).toBe(true);
  });

  test("ツリーが無ければ 対局 だけ", () => {
    expect(folderOptions(null).map((option) => option.value)).toEqual(["対局"]);
  });
});

describe("folderExists", () => {
  test("ツリーにあるフォルダは使える。消えたフォルダは使えない", () => {
    expect(folderExists("研究/角換わり", TREE)).toBe(true);
    expect(folderExists("消えた", TREE)).toBe(false);
  });

  test("対局 は無くても作るので使える", () => {
    expect(folderExists("対局", dir("/w"))).toBe(true);
  });
});
