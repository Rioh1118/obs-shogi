import { useCallback, useEffect, useRef, useState } from "react";
import type { DeleteQuery } from "@/entities/kifu/model/branch";
import type { AsyncResult } from "@/shared/lib/result";

export type PendingDelete = {
  query: DeleteQuery;
  /** 確認を表示した時点の、盤の棋譜の識別子。 */
  boardSeq: number;
  /** 「本譜」または「変化N」。 */
  label: string;
  /** 削除する手順の最初の指し手。読み取れない場合は空の文字列である。 */
  firstMove: string;
  /** 削除する手数。数えられない場合は `null` である。 */
  moveCount: number | null;
  error?: string;
};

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
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState<DeleteQuery | null>(null);

  const boardSeqRef = useRef(boardSeq);

  const requestDelete = useCallback(
    (pending: Omit<PendingDelete, "boardSeq" | "error">) => {
      setPendingDelete({ ...pending, boardSeq });
    },
    [boardSeq],
  );

  const cancelDelete = useCallback(() => setPendingDelete(null), []);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) return;

    const query = pendingDelete.query;
    setDeleting(query);
    const res = await deleteBranch(query).finally(() =>
      setDeleting((cur) => (cur === query ? null : cur)),
    );
    if (!res.success) {
      const stillHere = pendingDelete.boardSeq === boardSeqRef.current;
      setPendingDelete((prev) => {
        if (prev?.query === query) return { ...prev, error: res.error };
        if (prev) return prev;
        return stillHere ? { ...pendingDelete, error: res.error } : prev;
      });
      return;
    }
    setPendingDelete((prev) => (prev?.query === query ? null : prev));
  }, [deleteBranch, pendingDelete]);

  useEffect(() => {
    boardSeqRef.current = boardSeq;
  });

  useEffect(() => {
    setPendingDelete(null);
  }, [boardSeq]);

  return {
    pendingDelete,
    /** 表示している確認の削除を実行している間だけ true である。 */
    isDeleting: pendingDelete !== null && deleting === pendingDelete.query,
    requestDelete,
    confirmDelete,
    cancelDelete,
  };
}
