import { useCallback, useState } from "react";
import type { DeleteQuery } from "@/entities/kifu/model/branch";
import type { AsyncResult } from "@/shared/lib/result";
import type { BranchDeletion } from "@/widgets/kifu-stream/lib/branchDeletion";

/** 表示している確認。`boardSeq` は、確認を表示した時点の、盤の棋譜の識別子である。 */
type PendingDelete = BranchDeletion & { boardSeq: number; error?: string };

/**
 * 変化の削除の確認を保持して、確認の後に `deleteBranch` を実行する。
 *
 * 確認は、取り消した場合、削除が成功した場合、`boardSeq` が変わった場合に閉じる。失敗した場合は `error` を設定する。
 * 閉じた後に失敗した場合は、棋譜が同じで、別の確認がない場合だけ、もう一度表示する。
 */
export function useBranchDeleteConfirm(
  deleteBranch: (query: DeleteQuery) => AsyncResult<void, string>,
  boardSeq: number,
) {
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState<DeleteQuery | null>(null);

  const pendingDelete = pending?.boardSeq === boardSeq ? pending : null;

  const requestDelete = useCallback(
    (deletion: BranchDeletion) => setPending({ ...deletion, boardSeq }),
    [boardSeq],
  );

  const cancelDelete = () => setPending(null);

  const confirmDelete = async () => {
    if (!pendingDelete) return;

    const { query } = pendingDelete;
    setDeleting(query);
    const res = await deleteBranch(query).finally(() =>
      setDeleting((current) => (current === query ? null : current)),
    );
    setPending((current) => {
      if (current && current.query !== query) return current;
      return res.success ? null : { ...pendingDelete, error: res.error };
    });
  };

  return {
    pendingDelete,
    /** 表示している確認の削除を実行している間だけ true である。 */
    isDeleting: pendingDelete !== null && deleting === pendingDelete.query,
    requestDelete,
    confirmDelete,
    cancelDelete,
  };
}
