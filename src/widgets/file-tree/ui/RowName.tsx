import { commitName, useFileTreeActions, type FileTreeNode } from "@/entities/file-tree";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";
import NodeName from "@/widgets/file-tree/ui/NodeName";

type Props = {
  node: FileTreeNode;
  isRenaming: boolean;
  isDragging?: boolean;
  className?: string;
};

/** 行の名前。名前を変更している間は、入力欄を表示する。 */
export default function RowName({ node, isRenaming, isDragging, className }: Props) {
  const { renameNode, cancelInlineRename, pushError } = useFileTreeActions();

  if (!isRenaming) {
    return (
      <NodeName
        name={node.name}
        isFile={!node.isDirectory}
        isDragging={isDragging}
        className={className}
      />
    );
  }

  return (
    <InlineNameEditor
      initialName={node.name}
      selectMode={node.isDirectory ? "all" : "file"}
      onCancel={cancelInlineRename}
      onCommit={(nextName) =>
        commitName(nextName, (name) => renameNode(node, name), cancelInlineRename)
      }
      onUnshowable={pushError}
    />
  );
}
