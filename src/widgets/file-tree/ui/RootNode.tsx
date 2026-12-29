import { memo, useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import type { FileTreeNode } from "@/entities/file-tree";
import { DROP_ID, type DropData } from "@/widgets/file-tree/lib/dnd";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import FolderContents from "@/widgets/file-tree/ui/FolderContents";
import FolderRow from "@/widgets/file-tree/ui/FolderRow";
import { renderTreeNode } from "@/widgets/file-tree/ui/TreeNode";

type Props = {
  node: FileTreeNode;
  rows: TreeRowState;
};

const RootNode = memo(function RootNode({ node, rows }: Props) {
  const [isOpen, setIsOpen] = useState(true);
  const { setNodeRef, isOver } = useDroppable({
    id: DROP_ID.root(node.path),
    data: { destDir: node.path } satisfies DropData,
  });

  return (
    <>
      <FolderRow
        ref={setNodeRef}
        role="button"
        tabIndex={0}
        node={node}
        level={0}
        isOpen={isOpen}
        isRenaming={rows.renamingPath === node.path}
        isDropTarget={isOver}
        nameClassName="file-tree__rootName"
        onToggle={() => setIsOpen(!isOpen)}
      />
      {isOpen && (
        <FolderContents folder={node} level={1} rows={rows} renderChild={renderTreeNode} />
      )}
    </>
  );
});

export default RootNode;
