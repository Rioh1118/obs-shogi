import { describe, expect, test } from "vitest";
import type { FileConflictRequest } from "@/entities/file-tree";
import { conflictKey, describeConflict } from "@/features/file-conflict/lib/describeConflict";

describe("describeConflict", () => {
  test.each<[FileConflictRequest, string[]]>([
    [
      { kind: "create_directory", parentPath: "/w", dirName: "研究" },
      ["「研究」は既にあります", "この名前で作成", "研究", "場所", "/w"],
    ],
    [
      { kind: "rename_file", path: "/w/a.kif", newName: "b.kif" },
      ["「b.kif」は既にあります", "この名前に変更", "b.kif", "場所", "/w"],
    ],
    [
      { kind: "rename_directory", path: "C:\\w\\研究", newName: "実戦" },
      ["「実戦」は既にあります", "この名前に変更", "実戦", "場所", "C:\\w"],
    ],
    [
      { kind: "move_file", path: "/w/a.kif", destDir: "/w/研究" },
      ["「a.kif」は移動先にもあります", "この名前で移動", "a.kif", "移動先", "/w/研究"],
    ],
    [
      { kind: "move_directory", path: "C:\\w\\研究", destDir: "C:\\w\\実戦", newName: "新研究" },
      ["「新研究」は移動先にもあります", "この名前で移動", "新研究", "移動先", "C:\\w\\実戦"],
    ],
  ])("$kind", (request, expected) => {
    const { title, submitLabel, requestedName, placeLabel, place } = describeConflict(request);
    expect([title, submitLabel, requestedName, placeLabel, place]).toEqual(expected);
  });

  test("別の名前で実行した結果に、既にある項目の種類を書く", () => {
    const outcomeOf = (request: FileConflictRequest) => describeConflict(request).outcome;

    expect(outcomeOf({ kind: "move_file", path: "/w/a.kif", destDir: "/w/研究" })).toBe(
      "別の名前を付けて移動します。移動先の棋譜は変わりません。",
    );
    expect(outcomeOf({ kind: "rename_directory", path: "/w/研究", newName: "実戦" })).toBe(
      "「研究」を、別の名前に変更します。既にあるフォルダは変わりません。",
    );
  });
});

describe("conflictKey", () => {
  const error = { code: "already_exists", message: "" } as const;
  const keyOf = (request: FileConflictRequest) => conflictKey({ request, error });

  test("同じ操作を別の名前で再実行しても、変わらない", () => {
    const move: FileConflictRequest = { kind: "move_file", path: "/w/a.kif", destDir: "/w/研究" };
    expect(keyOf({ ...move, newName: "b.kif" })).toBe(keyOf(move));
  });

  test("移動する場所が違えば、変わる", () => {
    const move: FileConflictRequest = { kind: "move_file", path: "/w/a.kif", destDir: "/w/研究" };
    expect(keyOf({ ...move, destDir: "/w/実戦" })).not.toBe(keyOf(move));
  });
});
