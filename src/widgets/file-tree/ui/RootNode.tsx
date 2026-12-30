import { memo } from "react";
import { useDroppable } from "@dnd-kit/core";
import type { FileTreeNode } from "@/entities/file-tree";
import { DROP_ID, type DropData } from "@/widgets/file-tree/lib/dnd";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import FolderContents from "@/widgets/file-tree/ui/FolderContents";
import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import NodeName from "@/widgets/file-tree/ui/NodeName";
import RowName from "@/widgets/file-tree/ui/RowName";
import { renderTreeNode } from "@/widgets/file-tree/ui/TreeNode";
import TreeNodeActions from "@/widgets/file-tree/ui/TreeNodeActions";
import { useRowMenuHandlers } from "@/widgets/file-tree/ui/useRowMenuHandlers";

type Props = {
  node: FileTreeNode;
  rows: TreeRowState;
};

/** 棋譜の一覧の見出しと、ワークスペースの直下の行。見出しは、ワークスペースのフォルダの操作の対象である。 */
const RootNode = memo(function RootNode({ node, rows }: Props) {
  const menuHandlers = useRowMenuHandlers(node);
  const { setNodeRef, isOver } = useDroppable({
    id: DROP_ID.root(node.path),
    data: { destDir: node.path } satisfies DropData,
  });
  const isRenaming = rows.renamingPath === node.path;

  return (
    <>
      <NodeBox
        ref={setNodeRef}
        {...menuHandlers}
        role="group"
        aria-label={`棋譜（${node.name}）`}
        tabIndex={0}
        level={0}
        nodePath={node.path}
        title={isRenaming ? undefined : node.path}
        className={`file-tree__head ${isOver ? "node-box__droppable-over" : ""}`}
        action={<TreeNodeActions dirPath={node.path} />}
      >
        {isRenaming ? <RowName node={node} isRenaming /> : <NodeName name="棋譜" />}
      </NodeBox>
      <FolderContents folder={node} level={0} rows={rows} renderChild={renderTreeNode} />
    </>
  );
});

export default RootNode;
