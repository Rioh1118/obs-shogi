import type { FileTreeNode } from "@/entities/file-tree";
import { relative, normalize } from "pathe";

export const DROP_ID = {
  blank: "drop:blank",
  root: (rootPath: string) => `drop:root:${rootPath}`,
  dir: (dirPath: string) => `drop:dir:${dirPath}`,
  file: (filePath: string) => `drop:file:${filePath}`,
} as const;

/** ドロップの対象の `useDroppable` の `data` に設定する値。`destDir` に項目を移動する。 */
export type DropData = {
  kind: "drop";
  destDir: string;
  via: "file" | "dir" | "root" | "blank";
};

export type DragData = {
  kind: "tree-node";
  path: string;
  isDirectory: boolean;
};

/** 親のフォルダのパスを返す。区切り文字は `p` と同じである。ルートの場合は、区切り文字を含める。 */
export function parentDir(p: string) {
  const cut = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (cut < 0) return "";
  const head = p.slice(0, cut);
  return head === "" || /^[a-zA-Z]:$/.test(head) ? p.slice(0, cut + 1) : head;
}

export function isDescendantDir(srcDir: string, destDir: string) {
  const from = normalize(srcDir);
  const to = normalize(destDir);

  if (from === to) return true;

  const rel = relative(from, to);

  return rel !== "" && !rel.startsWith("..") && !rel.startsWith("/") && !/^[a-zA-Z]:/.test(rel);
}

/** 現在の親のフォルダ、項目自身、子孫のフォルダへの移動の場合に、false を返す。 */
export function canMoveInto(node: FileTreeNode, destDir: string) {
  if (normalize(parentDir(node.path)) === normalize(destDir)) return false;
  return !(node.isDirectory && isDescendantDir(node.path, destDir));
}

export function buildNodeMap(root: FileTreeNode | null) {
  const m = new Map<string, FileTreeNode>();
  if (!root) return m;

  const walk = (n: FileTreeNode) => {
    m.set(n.path, n);
    n.children?.forEach(walk);
  };
  walk(root);
  return m;
}
