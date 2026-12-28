import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { separatorOf } from "@/entities/file-tree/lib/path";

export type DirOption = {
  value: string;
  label: string;
};

export function collectDirs(node: FileTreeNode, rootPath: string): DirOption[] {
  const dirs: DirOption[] = [];
  const rootLabel = separatorOf(rootPath);

  function walk(current: FileTreeNode) {
    if (!current.isDirectory) return;
    dirs.push({
      value: current.path,
      label: current.path === rootPath ? rootLabel : current.path.slice(rootPath.length),
    });
    for (const child of current.children ?? []) walk(child);
  }

  walk(node);
  return dirs;
}
