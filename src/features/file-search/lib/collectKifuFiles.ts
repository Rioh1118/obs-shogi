import type { FileTreeNode } from "@/entities/file-tree";

export type KifuFile = {
  path: string;
  /** ワークスペースからの相対パス。区切りは、OS に関係なく `/` である */
  relPath: string;
};

export function collectKifuFiles(root: FileTreeNode): KifuFile[] {
  const out: KifuFile[] = [];
  const walk = (node: FileTreeNode, prefix: string) => {
    for (const child of node.children ?? []) {
      const rel = prefix === "" ? child.name : `${prefix}/${child.name}`;
      if (child.isDirectory) walk(child, rel);
      else out.push({ path: child.path, relPath: rel });
    }
  };
  walk(root, "");
  return out;
}
