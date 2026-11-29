import type { FileTreeNode } from "@/entities/file-tree";

export type KifuFile = {
  path: string;
  /** ワークスペースからの相対パス。ツリーの名前を `/` でつないだもの */
  relPath: string;
};

/**
 * ツリーにある棋譜を、ツリーの順に並べる。
 *
 * ツリーから集めるので、棋譜検索が引く棋譜はツリーに出る棋譜と同じになる。
 * ツリーの走査が打ち切った（`truncated`）フォルダの残りは、どちらにも出ない。
 */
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
