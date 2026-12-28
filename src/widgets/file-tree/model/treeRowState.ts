import type { FileTreeNode } from "@/entities/file-tree";

/** ファイルツリーの行の表示に必要な状態。`FileTree` が作成して、行に props で渡す。 */
export type TreeRowState = {
  selectedPath: string | null;
  /**
   * 行を押しても、棋譜を開き直さない棋譜のパス。
   *
   * ファイルツリーが開いた棋譜と、盤に表示している棋譜が一致する場合だけ、値がある。
   */
  reopenSkippablePath: string | null;
  renamingPath: string | null;
  creatingDirParentPath: string | null;
  expandedNodes: ReadonlySet<string>;
};

type TreeRowSource = {
  selectedNode: FileTreeNode | null;
  activeKifuPath: string | null;
  renamingPath: string | null;
  creatingDirParentPath: string | null;
  expandedNodes: ReadonlySet<string>;
};

export function treeRowStateOf(tree: TreeRowSource, loadedAbsPath: string | null): TreeRowState {
  return {
    selectedPath: tree.selectedNode?.path ?? null,
    reopenSkippablePath: tree.activeKifuPath === loadedAbsPath ? tree.activeKifuPath : null,
    renamingPath: tree.renamingPath,
    creatingDirParentPath: tree.creatingDirParentPath,
    expandedNodes: tree.expandedNodes,
  };
}
