import type { ReactNode } from "react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import DirectoryNode from "@/widgets/file-tree/ui/DirectoryNode";
import FileNode from "@/widgets/file-tree/ui/FileNode";

// 木の再帰はここだけで閉じる。
//
// 行の key はパス。`id` は走査のたびに振り直されるので、key にすると取り直すたびに
// 行が作り直され、改名の入力欄に打っている文字が消える。
//
// 部品でなく関数にしているのは、行ごとに包む部品を挟むと、ツリーの状態が変わるたびに
// その部品が見える行の数だけ描き直るため。
export function renderTreeNode(node: FileTreeNode, level: number, rows: TreeRowState): ReactNode {
  if (node.isDirectory) {
    return (
      <DirectoryNode
        key={node.path}
        node={node}
        level={level}
        rows={rows}
        renderChild={renderTreeNode}
      />
    );
  }
  return (
    <FileNode
      key={node.path}
      node={node}
      level={level}
      isSelected={rows.selectedPath === node.path}
      isRenaming={rows.renamingPath === node.path}
      canSkipReopen={rows.reopenSkippablePath === node.path}
    />
  );
}
