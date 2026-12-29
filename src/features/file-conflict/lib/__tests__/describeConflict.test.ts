import { describe, expect, test } from "vitest";
import type { FileConflictRequest } from "@/entities/file-tree";
import { conflictKey, describeConflict } from "@/features/file-conflict/lib/describeConflict";

const CREATE_FILE: FileConflictRequest = {
  kind: "create_file",
  parentPath: "/w",
  options: {
    fileName: "a.kif",
    format: "kif",
    gameInfo: {},
    initialPosition: { preset: "HIRATE" },
  },
};

const row = (request: FileConflictRequest) => {
  const { title, submitLabel, action, noun, requestedName, source, destination } =
    describeConflict(request);
  return [title, submitLabel, action, noun, requestedName, source, destination];
};

describe("describeConflict", () => {
  test.each<[FileConflictRequest, (string | null)[]]>([
    [
      CREATE_FILE,
      ["同名のファイルが既に存在します", "名前を変更", "作成", "ファイル", "a.kif", null, "/w"],
    ],
    [
      { kind: "import_file", parentPath: "/w", fileName: "b.kif", rawContent: "" },
      [
        "同名のファイルが既に存在します",
        "名前を変更",
        "インポート",
        "ファイル",
        "b.kif",
        null,
        "/w",
      ],
    ],
    [
      { kind: "create_directory", parentPath: "/w", dirName: "研究" },
      [
        "同名のフォルダが既に存在します",
        "名前を変更",
        "フォルダ作成",
        "フォルダ",
        "研究",
        null,
        "/w",
      ],
    ],
    [
      { kind: "rename_file", path: "/w/a.kif", newName: "b.kif" },
      [
        "変更先のファイル名が既に使われています",
        "名前を変更",
        "名前変更",
        "ファイル",
        "b.kif",
        "/w/a.kif",
        "/w",
      ],
    ],
    [
      { kind: "rename_directory", path: "C:\\w\\研究", newName: "実戦" },
      [
        "変更先のフォルダ名が既に使われています",
        "名前を変更",
        "名前変更",
        "フォルダ",
        "実戦",
        "C:\\w\\研究",
        "C:\\w",
      ],
    ],
    [
      { kind: "move_file", path: "/w/a.kif", destDir: "/w/研究" },
      [
        "移動先に同名のファイルが既に存在します",
        "別名で移動",
        "移動",
        "ファイル",
        "a.kif",
        "/w/a.kif",
        "/w/研究",
      ],
    ],
    [
      { kind: "move_directory", path: "C:\\w\\研究", destDir: "C:\\w\\実戦", newName: "新研究" },
      [
        "移動先に同名のフォルダが既に存在します",
        "別名で移動",
        "移動",
        "フォルダ",
        "新研究",
        "C:\\w\\研究",
        "C:\\w\\実戦",
      ],
    ],
  ])("$kind", (request, expected) => {
    expect(row(request)).toEqual(expected);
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
