import type { FileTreeNode } from "@/entities/file-tree/model/types";

/** ルートから `targetPath` の項目までの配列を返す。項目がない場合は `null` を返す */
export function findNodeChain(
  node: FileTreeNode,
  targetPath: string,
  chain: FileTreeNode[] = [],
): FileTreeNode[] | null {
  const nextChain = [...chain, node];

  if (node.path === targetPath) return nextChain;

  for (const child of node.children ?? []) {
    const found = findNodeChain(child, targetPath, nextChain);
    if (found) return found;
  }

  return null;
}

/** `targetPath` の項目を返す。項目がない場合は `null` を返す */
export function findNode(root: FileTreeNode, targetPath: string): FileTreeNode | null {
  const chain = findNodeChain(root, targetPath);
  return chain ? chain[chain.length - 1] : null;
}
