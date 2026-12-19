import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { collectDirs } from "@/entities/file-tree/lib/collectDirs";
import { separatorOf } from "@/entities/file-tree/lib/path";

/**
 * ツリーにあるフォルダの、ワークスペースからの相対パス。木の並び（深さ優先）で、先頭はワークスペース自身（空文字）。
 *
 * 相対パスの区切りは OS によらず `/`。設定に残す記憶（記録先、保存先）もこの形なので、
 * ワークスペースを開き直しても、Windows と macOS の間で設定を持ち運んでも同じ場所を指す。
 */
export function relativeDirs(tree: FileTreeNode): string[] {
  // `\` を区切りと読むのは Windows だけ。macOS と Linux では名前の一部になりうる
  const windows = separatorOf(tree.path) === "\\";
  return collectDirs(tree, tree.path).map((dir) => {
    if (dir.value === tree.path) return "";
    const label = windows ? dir.label.replace(/\\/g, "/") : dir.label;
    return label.replace(/^\//, "");
  });
}

/** 書き手へ渡す絶対パス。区切りはワークスペースのパスに揃える */
export function absoluteDir(rootPath: string, dir: string): string {
  if (dir === "") return rootPath;
  const separator = separatorOf(rootPath);
  const base = rootPath.endsWith(separator) ? rootPath.slice(0, -1) : rootPath;
  return `${base}${separator}${dir.split("/").join(separator)}`;
}
