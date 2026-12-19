import { memo, useState } from "react";
import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import DirectoryToggleIcon from "@/widgets/file-tree/ui/DirectoryToggleIcon";
import { renderTreeNode } from "@/widgets/file-tree/ui/TreeNode";
import TreeNodeActions from "@/widgets/file-tree/ui/TreeNodeActions";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";
import NodeName from "@/widgets/file-tree/ui/NodeName";
import FileIcon from "@/widgets/file-tree/ui/FileIcon";
import NewDirectoryRow from "@/widgets/file-tree/ui/NewDirectoryRow";
import TruncatedNotice from "@/widgets/file-tree/ui/TruncatedNotice";
import { useDroppable } from "@dnd-kit/core";
import { DROP_ID, type DropData } from "@/widgets/file-tree/lib/dnd";
import type { FileTreeNode } from "@/entities/file-tree";
import { commitName, useFileTreeActions } from "@/entities/file-tree";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import { useRowMenuHandlers } from "@/widgets/file-tree/ui/useRowMenuHandlers";

const RootNode = memo(function RootNode({
  node,
  rows,
}: {
  node: FileTreeNode;
  rows: TreeRowState;
}) {
  const { renameNode, cancelInlineRename, pushError } = useFileTreeActions();
  const menuHandlers = useRowMenuHandlers(node);
  const { setNodeRef, isOver } = useDroppable({
    id: DROP_ID.root(node.path),
    data: { kind: "drop", destDir: node.path, via: "root" } satisfies DropData,
  });

  const [isOpen, setIsOpen] = useState(true);
  const [isHovered, setIsHovered] = useState(false);

  const isRenaming = rows.renamingPath === node.path;

  const showCreateRow = isOpen && rows.creatingDirParentPath === node.path && !isRenaming;

  const handleCommitRename = (nextName: string) =>
    commitName(nextName, (name) => renameNode(node, name), cancelInlineRename);

  const handleClick = () => {
    // 改名中は折りたたまない。失敗の箱は行を押し広げて出るので、その文を読もうとした
    // クリックがここに来る。折りたたむと打った名前と理由が同時に消える
    if (isRenaming) return;
    setIsOpen(!isOpen);
  };

  return (
    <>
      <NodeBox
        ref={setNodeRef}
        level={0}
        nodePath={node.path}
        className={isOver ? "node-box__droppable-over" : ""}
        onClick={handleClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        {...menuHandlers}
        role="button"
        tabIndex={0}
        action={
          isHovered ? (
            <TreeNodeActions nodePath={node.path} isDirectory={node.isDirectory} />
          ) : undefined
        }
      >
        <DirectoryToggleIcon isExpanded={isOpen} />
        <FileIcon type="folder" isOpen={isOpen} />
        {isRenaming ? (
          <InlineNameEditor
            initialName={node.name}
            selectMode="all"
            onCancel={cancelInlineRename}
            onCommit={handleCommitRename}
            onUnshowable={pushError}
          />
        ) : (
          <NodeName name={node.name} className="file-tree__rootName" />
        )}
      </NodeBox>

      {isOpen && (
        <>
          {showCreateRow && <NewDirectoryRow parentPath={node.path} level={1} />}
          {node.children?.map((child) => renderTreeNode(child, 1, rows))}
          {node.truncated && <TruncatedNotice level={1} />}
        </>
      )}
    </>
  );
});

export default RootNode;
