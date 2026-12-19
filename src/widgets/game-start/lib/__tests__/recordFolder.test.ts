import { describe, expect, test } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree";
import { absoluteFolder, folderExists, folderOptions } from "@/widgets/game-start/lib/recordFolder";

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
  test("先頭は 対局、続いてツリーのフォルダ。対局 は2度出さない", () => {
    expect(folderOptions(TREE, "対局").map((option) => option.value)).toEqual([
      "対局",
      "",
      "研究",
      "研究/角換わり",
    ]);
  });

  test("対局 はまだ無くても出す", () => {
    expect(folderOptions(dir("/w"), "対局").map((option) => option.value)).toEqual(["対局", ""]);
  });

  test("選んでいるフォルダが消えていたら末尾に残す", () => {
    expect(folderOptions(dir("/w"), "消えた").map((option) => option.value)).toEqual([
      "対局",
      "",
      "消えた",
    ]);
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

describe("absoluteFolder", () => {
  test("ルートのパスに足す。ルートはルートのまま", () => {
    expect(absoluteFolder("/w", "研究/角換わり")).toBe("/w/研究/角換わり");
    expect(absoluteFolder("/w", "")).toBe("/w");
  });

  test("区切りはルートのパスに揃える", () => {
    expect(absoluteFolder("C:\\w", "研究/角換わり")).toBe("C:\\w\\研究\\角換わり");
  });
});
