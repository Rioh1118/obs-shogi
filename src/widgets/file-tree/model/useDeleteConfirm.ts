import { useState } from "react";
import { isSameOrDescendantPath, useFileTree, type FileTreeNode } from "@/entities/file-tree";

/**
 * 削除の確認と、実行中の削除の状態。確認を閉じても、削除は続行する。
 * 実行中の項目と、その中の項目の確認を開いた場合は、もう一度実行できない。
 */
export function useDeleteConfirm() {
  const { deleteNode } = useFileTree();
  const [target, setTarget] = useState<FileTreeNode | null>(null);
  const [runningPaths, setRunningPaths] = useState<readonly string[]>([]);

  const confirm = async () => {
    if (!target) return;
    const { path } = target;

    setRunningPaths((paths) => [...paths, path]);
    try {
      await deleteNode(target); // async-result-ignored: 失敗は `error` に保持して、`FileTree` が表示する
    } finally {
      setRunningPaths((paths) => paths.filter((running) => running !== path));
      setTarget((current) =>
        current && isSameOrDescendantPath(current.path, path) ? null : current,
      );
    }
  };

  return {
    target,
    isDeleting:
      target !== null && runningPaths.some((path) => isSameOrDescendantPath(target.path, path)),
    request: setTarget,
    confirm,
    cancel: () => setTarget(null),
  };
}
