import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import DirectoryToggleIcon from "@/widgets/file-tree/ui/DirectoryToggleIcon";
import FileIcon from "@/widgets/file-tree/ui/FileIcon";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";
import NodeName from "@/widgets/file-tree/ui/NodeName";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { DROP_ID, parentDir, type DragData, type DropData } from "@/widgets/file-tree/lib/dnd";
import { memo } from "react";
import type { FileTreeNode } from "@/entities/file-tree";
import { commitName, useFileTreeActions } from "@/entities/file-tree";
import { useRowMenuHandlers } from "@/widgets/file-tree/ui/useRowMenuHandlers";

type FileNodeProps = {
  level: number;
  node: FileTreeNode;
  isSelected: boolean;
  isRenaming: boolean;
  /** 押し直しで開き直しを省いてよい（`TreeRowState` の `reopenSkippablePath`） */
  canSkipReopen: boolean;
};

const FileNode = memo(function FileNode({
  level,
  node,
  isSelected,
  isRenaming,
  canSkipReopen,
}: FileNodeProps) {
  const { openKifuNode, selectNode, renameNode, cancelInlineRename, pushError } =
    useFileTreeActions();
  const menuHandlers = useRowMenuHandlers(node);

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({
    id: node.path,
    data: { kind: "tree-node", path: node.path, isDirectory: false } satisfies DragData,
    disabled: isRenaming,
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: DROP_ID.file(node.path),
    data: {
      kind: "drop",
      destDir: parentDir(node.path),
      via: "file",
    } satisfies DropData,
  });

  const setNodeRef = (el: HTMLDivElement | null) => {
    setDragRef(el);
    setDropRef(el);
  };

  const handleClick = () => {
    if (isRenaming || isDragging) return;
    if (node.isDirectory) return;

    selectNode(node);

    if (!canSkipReopen) {
      void openKifuNode(node); // async-result-ignored: openKifuNode が kifuError に積む
    }
  };

  const handleCommitRename = (nextName: string) =>
    commitName(nextName, (name) => renameNode(node, name), cancelInlineRename);

  return (
    <NodeBox
      ref={setNodeRef}
      level={level}
      nodePath={node.path}
      onClick={handleClick}
      isSelected={isSelected}
      {...menuHandlers}
      className={`${isOver ? "node-box__droppable-over" : ""} ${isDragging ? "node-box--drag-source" : ""}`}
      style={{
        transform: CSS.Translate.toString(transform),
      }}
      {...attributes}
      {...listeners}
    >
      <DirectoryToggleIcon />
      <FileIcon type="kif-file" />
      {isRenaming ? (
        <InlineNameEditor
          initialName={node.name}
          selectMode="file"
          onCancel={cancelInlineRename}
          onCommit={handleCommitRename}
          onUnshowable={pushError}
        />
      ) : (
        <NodeName name={node.name} isFile isDragging={isDragging} />
      )}
    </NodeBox>
  );
});

export default FileNode;
