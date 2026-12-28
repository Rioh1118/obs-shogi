import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { collectDirs } from "@/entities/file-tree/lib/collectDirs";
import { separatorOf } from "@/entities/file-tree/lib/path";

/**
 * 全部のフォルダの、ワークスペースのフォルダからの相対パスを返す。区切りの文字は、OS に関係なく
 * `/` である。先頭の値は、ワークスペースのフォルダを示す空の文字列である
 */
export function relativeDirs(tree: FileTreeNode): string[] {
  const windows = separatorOf(tree.path) === "\\";
  return collectDirs(tree, tree.path).map((dir) => {
    if (dir.value === tree.path) return "";
    const label = windows ? dir.label.replace(/\\/g, "/") : dir.label;
    return label.replace(/^\//, "");
  });
}

/** `relativeDirs` が返した相対パスを、絶対パスに変換する */
export function absoluteDir(rootPath: string, dir: string): string {
  if (dir === "") return rootPath;
  const separator = separatorOf(rootPath);
  const base = rootPath.endsWith(separator) ? rootPath.slice(0, -1) : rootPath;
  return `${base}${separator}${dir.split("/").join(separator)}`;
}
