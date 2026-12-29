import { memo } from "react";
import { useFileTreeActions, type FileTreeNode } from "@/entities/file-tree";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import { useRowDrag } from "@/widgets/file-tree/model/useRowDrag";
import FolderContents, { type RenderChild } from "@/widgets/file-tree/ui/FolderContents";
import FolderRow from "@/widgets/file-tree/ui/FolderRow";

type Props = {
  level: number;
  node: FileTreeNode;
  rows: TreeRowState;
  renderChild: RenderChild;
};

const DirectoryNode = memo(function DirectoryNode({ level, node, rows, renderChild }: Props) {
  const { toggleNode } = useFileTreeActions();
  const isOpen = rows.expandedNodes.has(node.path);
  const isRenaming = rows.renamingPath === node.path;
  const { rowProps, transform, isDragging, isOver } = useRowDrag(node, { disabled: isRenaming });

  return (
    <>
      <FolderRow
        {...rowProps}
        style={{ transform, opacity: isDragging ? 0.5 : undefined }}
        node={node}
        level={level}
        isOpen={isOpen}
        isRenaming={isRenaming}
        isDropTarget={isOver}
        isDragging={isDragging}
        onToggle={() => toggleNode(node.path)}
      />
      {isOpen && (
        <FolderContents folder={node} level={level + 1} rows={rows} renderChild={renderChild} />
      )}
    </>
  );
});

export default DirectoryNode;
