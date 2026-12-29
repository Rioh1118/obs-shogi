import { useCallback, useState } from "react";
import { useFileTree, type FileTreeFailure } from "@/entities/file-tree";

/**
 * 表示する失敗と、再読み込みの操作を返す。再読み込みを実行している間も、前の失敗を表示し続ける。
 *
 * 操作の失敗から再読み込みして、再読み込みも失敗した場合は、`from` が `reload` になる。操作は完了していないので、
 * `isOperationCompleted` を偽のままにする。
 */
export function useFailureRetry() {
  const { error, refreshTree, clearError } = useFileTree();
  const [retriedFrom, setRetriedFrom] = useState<FileTreeFailure | null>(null);
  const [hasOperationFailed, setHasOperationFailed] = useState(false);

  const retry = useCallback(async () => {
    setRetriedFrom(error);
    if (error?.from === "operation") setHasOperationFailed(true);
    try {
      const reloaded = await refreshTree();
      if (reloaded.success) setHasOperationFailed(false);
    } finally {
      setRetriedFrom(null);
    }
  }, [error, refreshTree]);

  const dismiss = useCallback(() => {
    setRetriedFrom(null);
    setHasOperationFailed(false);
    clearError();
  }, [clearError]);

  const failure = error ?? retriedFrom;
  const isOperationCompleted = failure?.from === "reload" && !hasOperationFailed;

  return { failure, isOperationCompleted, retry, dismiss };
}
