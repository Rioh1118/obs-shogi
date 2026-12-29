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
      title={
        node.isDirectory
          ? `「${node.name}」フォルダを削除しますか？`
          : `「${node.name}」を削除しますか？`
      }
      subtitle={
        node.isDirectory
          ? "フォルダ内のファイルもすべて完全に削除されます。この操作は取り消せません。"
          : "ファイルは完全に削除されます。この操作は取り消せません。"
      }
      isLoading={isDeleting}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
