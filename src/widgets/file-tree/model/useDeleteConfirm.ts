import { useState } from "react";
import { useFileTree, type FileTreeNode } from "@/entities/file-tree";

/** 削除の確認の状態。確認を閉じても、実行中の削除は続行する。 */
export function useDeleteConfirm() {
  const { deleteNode } = useFileTree();
  const [target, setTarget] = useState<FileTreeNode | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const confirm = async () => {
    if (!target) return;
    setIsDeleting(true);
    try {
      await deleteNode(target); // async-result-ignored: 失敗は `error` に保持して、`FileTree` が表示する
    } finally {
      setIsDeleting(false);
      setTarget(null);
    }
  };

  return { target, isDeleting, request: setTarget, confirm, cancel: () => setTarget(null) };
}
