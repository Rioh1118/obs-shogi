import { useState } from "react";
import type { StudyPosition } from "@/entities/study-positions/model/types";

/**
 * 一覧で選択している課題局面を返す。
 *
 * 一覧が空ではない間は、必ず1つを選択する。選択していた課題局面が一覧からなくなった場合は、先頭を選択する。
 */
export function usePositionSelection(positions: StudyPosition[]) {
  const [selectedId, select] = useState<string | null>(null);

  const index = Math.max(
    0,
    positions.findIndex((p) => p.id === selectedId),
  );
  const selected = positions[index] ?? null;

  const nextId = selected?.id ?? null;
  if (nextId !== selectedId) select(nextId);

  const move = (delta: number) => {
    const next = Math.max(0, Math.min(positions.length - 1, index + delta));
    select(positions[next]?.id ?? null);
  };

  return { index, selected, select, move };
}
