import type { FileTreeNode } from "@/entities/file-tree/model/types";

/**
 * 2つのファイルツリーの、画面に表示する内容が同じである場合に真を返す。`id`、`lastModified`、
 * `size` の違いは無視する
 */
export function isSameTree(a: FileTreeNode, b: FileTreeNode): boolean {
  if (
    a.name !== b.name ||
    a.path !== b.path ||
    a.isDirectory !== b.isDirectory ||
    a.truncated !== b.truncated ||
    a.kifuInfo?.format !== b.kifuInfo?.format
  ) {
    return false;
  }
  const ac = a.children;
  const bc = b.children;
  if (ac === undefined || bc === undefined) return ac === bc;
  if (ac.length !== bc.length) return false;
  return ac.every((child, i) => isSameTree(child, bc[i]));
}
