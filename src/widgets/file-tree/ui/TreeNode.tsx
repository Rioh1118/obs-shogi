import type { ReactNode } from "react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import DirectoryNode from "@/widgets/file-tree/ui/DirectoryNode";
import FileNode from "@/widgets/file-tree/ui/FileNode";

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
