import { memo } from "react";
import { useFileTreeActions, type FileTreeNode } from "@/entities/file-tree";
import { useRowDrag } from "@/widgets/file-tree/model/useRowDrag";
import DirectoryToggleIcon from "@/widgets/file-tree/ui/DirectoryToggleIcon";
import FileIcon from "@/widgets/file-tree/ui/FileIcon";
import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import RowName from "@/widgets/file-tree/ui/RowName";
import { useRowMenuHandlers } from "@/widgets/file-tree/ui/useRowMenuHandlers";

type Props = {
  level: number;
  node: FileTreeNode;
  isSelected: boolean;
  isRenaming: boolean;
  canSkipReopen: boolean;
};

const FileNode = memo(function FileNode({
  level,
  node,
  isSelected,
  isRenaming,
  canSkipReopen,
}: Props) {
  const { openKifuNode, selectNode } = useFileTreeActions();
  const menuHandlers = useRowMenuHandlers(node);
  const { rowProps, transform, isDragging, isOver } = useRowDrag(node, { disabled: isRenaming });

  const handleClick = () => {
    if (isRenaming || isDragging) return;
    selectNode(node);
    if (!canSkipReopen) {
      void openKifuNode(node); // async-result-ignored: 失敗は `kifuError` に保持して、`KifuReadErrorDialog` が表示する
    }
  };

  return (
    <NodeBox
      {...rowProps}
      {...menuHandlers}
      level={level}
      nodePath={node.path}
      isSelected={isSelected}
      className={isOver ? "node-box__droppable-over" : ""}
      style={{ transform }}
      onClick={handleClick}
    >
      <DirectoryToggleIcon />
      <FileIcon type="kif-file" />
      <RowName node={node} isRenaming={isRenaming} isDragging={isDragging} />
    </NodeBox>
  );
});

export default FileNode;
