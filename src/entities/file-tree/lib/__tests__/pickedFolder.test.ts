import { describe, expect, test } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { placePickedFolder } from "@/entities/file-tree/lib/pickedFolder";

const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({ name, path, isDirectory: true, children }) as FileTreeNode;

const TREE = dir("w", "/Users/me/w", [
  dir("研究", "/Users/me/w/研究", [dir("角換わり", "/Users/me/w/研究/角換わり")]),
  // ワークスペースの中で閉じたリンク（`current -> 研究`）は、リンクの名前でも行がある
  dir("current", "/Users/me/w/current"),
  dir("棋譜データ", "/Users/me/w/棋譜データ"),
]);

describe("「選択…」で選んだフォルダをツリーと照らす（AC-F20・AC-F21・AC-F25）", () => {
  test("macOS で名前に \\ を含むフォルダは、その行に当たる", () => {
    const tree = dir("w", "/Users/me/w", [dir("a\\b", "/Users/me/w/a\\b")]);
    expect(placePickedFolder(tree, "/Users/me/w/a\\b")).toEqual({ kind: "inside", dir: "a\\b" });
  });

  test("ツリーの行に当たれば、ワークスペースからの相対パス", () => {
    expect(placePickedFolder(TREE, "/Users/me/w/研究/角換わり")).toEqual({
      kind: "inside",
      dir: "研究/角換わり",
    });
  });

  test("ワークスペース自身も当たる。末尾の区切りは見ない", () => {
    expect(placePickedFolder(TREE, "/Users/me/w/")).toEqual({ kind: "inside", dir: "" });
  });

  test("OS が NFD で返した名前も当たる", () => {
    const picked = "/Users/me/w/棋譜データ".normalize("NFD");
    expect(picked).not.toBe("/Users/me/w/棋譜データ");
    expect(placePickedFolder(TREE, picked)).toEqual({ kind: "inside", dir: "棋譜データ" });
  });

  test("閉じたリンクは、リンクの名前で返っても当たる", () => {
    expect(placePickedFolder(TREE, "/Users/me/w/current")).toEqual({
      kind: "inside",
      dir: "current",
    });
  });

  test("ワークスペースの外は outside。名前が前方だけ同じフォルダも外", () => {
    expect(placePickedFolder(TREE, "/Users/me/Desktop")).toEqual({ kind: "outside" });
    expect(placePickedFolder(TREE, "/Users/me/w2")).toEqual({ kind: "outside" });
  });

  test("ワークスペースの下でツリーに出ないフォルダは hidden", () => {
    expect(placePickedFolder(TREE, "/Users/me/w/.Trashes")).toEqual({ kind: "hidden" });
  });

  test("大小を区別する", () => {
    expect(placePickedFolder(TREE, "/Users/me/w/CURRENT")).toEqual({ kind: "hidden" });
  });

  test("Windows のパス", () => {
    const tree = dir("w", "C:\\w", [dir("研究", "C:\\w\\研究")]);
    expect(placePickedFolder(tree, "C:\\w\\研究")).toEqual({ kind: "inside", dir: "研究" });
    expect(placePickedFolder(tree, "D:\\研究")).toEqual({ kind: "outside" });
  });
});
