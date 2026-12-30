import type { FileTreeNode } from "@/entities/file-tree";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";

type Props = {
  node: FileTreeNode;
  isDeleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function DeleteNodeDialog({ node, isDeleting, onConfirm, onCancel }: Props) {
  return (
    <ConfirmDialog
      title={`「${node.name}」を削除しますか？`}
      subtitle={
        node.isDirectory
          ? "フォルダと、中のすべてのファイルを削除します。元に戻せません。"
          : "ファイルを削除します。元に戻せません。"
      }
      confirmLabel={node.isDirectory ? "フォルダを削除" : "削除"}
      isLoading={isDeleting}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
