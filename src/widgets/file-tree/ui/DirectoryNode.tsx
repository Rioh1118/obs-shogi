import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import FileIcon from "@/widgets/file-tree/ui/FileIcon";
import DirectoryToggleIcon from "@/widgets/file-tree/ui/DirectoryToggleIcon";
import { memo, useState, type ReactNode } from "react";
import TreeNodeActions from "@/widgets/file-tree/ui/TreeNodeActions";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";
import NodeName from "@/widgets/file-tree/ui/NodeName";
import NewDirectoryRow from "@/widgets/file-tree/ui/NewDirectoryRow";
import TruncatedNotice from "@/widgets/file-tree/ui/TruncatedNotice";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { DROP_ID, type DragData, type DropData } from "@/widgets/file-tree/lib/dnd";
import type { FileTreeNode } from "@/entities/file-tree";
import { commitName, useFileTreeActions } from "@/entities/file-tree";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import { useRowMenuHandlers } from "@/widgets/file-tree/ui/useRowMenuHandlers";

// TreeNode を import し返すと import/no-cycle に落ちる。子の描画は renderChild で受ける。
const DirectoryNode = memo(function DirectoryNode({
  level,
  node,
  rows,
  renderChild,
}: {
  level: number;
  node: FileTreeNode;
  rows: TreeRowState;
  /** 子ノードの描画。返す要素には key を付けること（ここでは付けない）。 */
  renderChild: (child: FileTreeNode, level: number, rows: TreeRowState) => ReactNode;
}) {
  const { toggleNode, renameNode, cancelInlineRename, pushError } = useFileTreeActions();
  const menuHandlers = useRowMenuHandlers(node);

  const [isHovered, setIsHovered] = useState(false);
  const isOpen = rows.expandedNodes.has(node.path);
  const isRenaming = rows.renamingPath === node.path;

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({
    id: node.path,
    data: {
      kind: "tree-node",
      path: node.path,
      isDirectory: true,
    } satisfies DragData,
    disabled: isRenaming,
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: DROP_ID.dir(node.path),
    data: { kind: "drop", destDir: node.path, via: "dir" } satisfies DropData,
  });

  const setNodeRef = (el: HTMLDivElement | null) => {
    setDragRef(el);
    setDropRef(el);
  };

  const showCreateRow = isOpen && rows.creatingDirParentPath === node.path && !isRenaming;

  const handleClick = () => {
    if (isRenaming) return;
    toggleNode(node.path);
  };

  const handleCommitRename = (nextName: string) =>
    commitName(nextName, (name) => renameNode(node, name), cancelInlineRename);

  return (
    <>
      <NodeBox
        ref={setNodeRef}
        level={level}
        nodePath={node.path}
        onClick={handleClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        {...menuHandlers}
        className={isOver ? "node-box__droppable-over" : ""}
        style={{
          transform: CSS.Translate.toString(transform),
          opacity: isDragging ? 0.5 : undefined,
        }}
        {...attributes}
        {...listeners}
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
          <NodeName name={node.name} isDragging={isDragging} />
        )}
      </NodeBox>
      {isOpen && (
        <>
          {showCreateRow && <NewDirectoryRow parentPath={node.path} level={level + 1} />}
          {node.children?.map((child) => renderChild(child, level + 1, rows))}
          {node.truncated && <TruncatedNotice level={level + 1} />}
        </>
      )}
    </>
  );
});

export default DirectoryNode;
