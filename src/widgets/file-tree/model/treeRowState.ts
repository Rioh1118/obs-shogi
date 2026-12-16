import type { FileTreeNode } from "@/entities/file-tree";

/**
 * ツリーの行を描き分けるのに要る状態。`FileTree` が1つにまとめ、行へ下ろす。
 *
 * 行はツリーの状態を Context から読まない。読むと、メニューを開く・1行を選ぶといった
 * どの変化でも見える行の全部が描き直る。行は親からこの値か、自分の行の真偽だけを受け取り、
 * 真偽の変わらない棋譜の行は描き直らない（行は `memo`）。
 */
export type TreeRowState = {
  /** 選んでいる節のパス。`id` で比べない。走査のたびに振り直され、読み直しは選択を張り替えない */
  selectedPath: string | null;
  /**
   * ツリーと盤の両方が指している棋譜。押し直しで開き直しを省いてよいのはこの行だけ。
   *
   * 2つはずれる（それぞれの意味は `activeKifuPath` と `loadedAbsPath` の doc）。
   * 片方だけで判定すると、ずれている間の押し直しが片側ずつ効かなくなる。
   *
   * - ツリーだけを見ると、載せられなかった棋譜が「開いている」ことになって押し直せない
   * - 盤だけを見ると、その前に開いていた棋譜へ戻れない。盤は既にそれを出しているので
   *   戻れたように見えるが、`activeKifuPath` は載せられなかったほうを指したままなので、
   *   `persistIfPossible` の検査が以降の書き込みを全部止める
   */
  reopenSkippablePath: string | null;
  renamingPath: string | null;
  creatingDirParentPath: string | null;
  expandedNodes: ReadonlySet<string>;
};

/** ツリーの状態のうち、行の描き分けに要る欄 */
type TreeRowSource = {
  selectedNode: FileTreeNode | null;
  activeKifuPath: string | null;
  renamingPath: string | null;
  creatingDirParentPath: string | null;
  expandedNodes: ReadonlySet<string>;
};

/** ツリーの状態と盤に載っている棋譜（`loadedAbsPath`）から、行へ下ろす状態を組む */
export function treeRowStateOf(tree: TreeRowSource, loadedAbsPath: string | null): TreeRowState {
  return {
    selectedPath: tree.selectedNode?.path ?? null,
    reopenSkippablePath: tree.activeKifuPath === loadedAbsPath ? tree.activeKifuPath : null,
    renamingPath: tree.renamingPath,
    creatingDirParentPath: tree.creatingDirParentPath,
    expandedNodes: tree.expandedNodes,
  };
}
