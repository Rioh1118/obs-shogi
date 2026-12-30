import { useState } from "react";
import { causeOf } from "@/entities/study-positions/lib/causeOf";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";

type Deletion = {
  target: StudyPosition;
  status: "asking" | "deleting" | { failed: string };
};

/**
 * 削除の確認と、削除の実行を扱う。
 *
 * 削除を開始した時点で、`positions` の次の課題局面（ない場合は前の課題局面）を選択する。失敗した場合は、削除する
 * 課題局面を選択して、確認の中に表示する理由を返す。確認を閉じていた場合も、もう一度表示する。
 */
export function usePositionDeletion(
  positions: readonly StudyPosition[],
  select: (id: string | null) => void,
) {
  const { deletePosition } = useStudyPositions();
  const [deletion, setDeletion] = useState<Deletion | null>(null);

  const run = async () => {
    if (deletion === null) return;
    const { target } = deletion;
    const index = positions.findIndex((p) => p.id === target.id);
    const next = positions[index + 1] ?? positions[index - 1] ?? null;

    setDeletion({ target, status: "deleting" });
    select(next?.id ?? null);
    try {
      await deletePosition(target.id);
      setDeletion(null);
    } catch (e) {
      console.error("[study-positions] delete failed:", e);
      select(target.id);
      setDeletion({
        target,
        status: { failed: causeOf(e) },
      });
    }
  };

  const status = deletion?.status;

  return {
    target: deletion?.target ?? null,
    isDeleting: status === "deleting",
    error: typeof status === "object" ? status.failed : undefined,
    ask: (target: StudyPosition) => setDeletion({ target, status: "asking" }),
    cancel: () => setDeletion(null),
    run,
  };
}
