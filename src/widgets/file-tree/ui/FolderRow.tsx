import { useState, type ComponentPropsWithRef } from "react";
import type { FileTreeNode } from "@/entities/file-tree";
import DirectoryToggleIcon from "@/widgets/file-tree/ui/DirectoryToggleIcon";
import FileIcon from "@/widgets/file-tree/ui/FileIcon";
import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import RowName from "@/widgets/file-tree/ui/RowName";
import TreeNodeActions from "@/widgets/file-tree/ui/TreeNodeActions";
import { useRowMenuHandlers } from "@/widgets/file-tree/ui/useRowMenuHandlers";

type Props = {
  node: FileTreeNode;
  level: number;
  isOpen: boolean;
  isRenaming: boolean;
  isDropTarget: boolean;
  isDragging?: boolean;
  nameClassName?: string;
  onToggle: () => void;
} & Omit<ComponentPropsWithRef<"div">, "className" | "children" | "onToggle">;

/** ワークスペースの行と、フォルダの行。ポインタを重ねている間は、作成のボタンを表示する。 */
export default function FolderRow({
  node,
  level,
  isOpen,
  isRenaming,
  isDropTarget,
  isDragging,
  nameClassName,
  onToggle,
  ...rowProps
}: Props) {
  const menuHandlers = useRowMenuHandlers(node);
  const [isHovered, setIsHovered] = useState(false);

  return (
    <NodeBox
      {...rowProps}
      {...menuHandlers}
      level={level}
      nodePath={node.path}
      className={isDropTarget ? "node-box__droppable-over" : ""}
      onClick={() => {
        if (!isRenaming) onToggle();
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      action={isHovered ? <TreeNodeActions dirPath={node.path} /> : undefined}
    >
      <DirectoryToggleIcon isExpanded={isOpen} />
      <FileIcon type="folder" isOpen={isOpen} />
      <RowName
        node={node}
        isRenaming={isRenaming}
        isDragging={isDragging}
        className={nameClassName}
      />
    </NodeBox>
  );
}
