import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { isSameOrDescendantPath } from "@/entities/file-tree/lib/path";
import { absoluteDir, relativeDirs } from "@/entities/file-tree/lib/relativeDir";

/**
 * OS のダイアログで選択したフォルダの位置。
 *
 * - `inside`: ファイルツリーにある。`dir` はワークスペースのフォルダからの相対パスである
 * - `outside`: ワークスペースの外にある
 * - `hidden`: ワークスペースの中にあるが、ファイルツリーにない
 */
export type PickedFolder =
  { kind: "inside"; dir: string } | { kind: "outside" } | { kind: "hidden" };

/**
 * OS のダイアログで選択したパスを、ファイルツリーのフォルダと照合する。macOS は NFD のパスを返す
 * 場合があるので、NFC に変換して比較する。大文字と小文字は区別する
 */
export function placePickedFolder(tree: FileTreeNode, picked: string): PickedFolder {
  const target = trimEnd(picked.normalize("NFC"));
  const dir = relativeDirs(tree).find(
    (candidate) => trimEnd(absoluteDir(tree.path, candidate).normalize("NFC")) === target,
  );
  if (dir !== undefined) return { kind: "inside", dir };
  return isSameOrDescendantPath(target, tree.path.normalize("NFC"))
    ? { kind: "hidden" }
    : { kind: "outside" };
}

function trimEnd(path: string): string {
  if (path === "/" || /^[A-Za-z]:[\\/]$/.test(path)) return path;
  return path.replace(/[\\/]+$/, "");
}
