import {
  descendTo,
  forkIndexAt,
  type CursorPath,
  type PlannedCursor,
} from "@/entities/kifu/model/cursor";
import { branchIndexFromSelection, type BranchIndex } from "@/entities/kifu/model/branch";
import type { StreamRow } from "@/entities/game";

export const branchIndexFromRow = (r: StreamRow): BranchIndex => {
  return branchIndexFromSelection(r.selectedForkIndex);
};

export type ForkMenuAction =
  { kind: "goToIndex"; te: number } | { kind: "applyCursor"; cursor: CursorPath };

/**
 * 分岐メニューで選択した項目に対応する操作を返す。`forkIndex` の `null` は本譜である。
 *
 * 分岐の計画で選択済みの項目の場合は、手数だけを移動する。
 */
export function resolveForkSelection(
  planned: PlannedCursor,
  te: number,
  forkIndex: number | null,
): ForkMenuAction {
  const selected = forkIndexAt(planned.forkPointers, te);
  if (selected === forkIndex) return { kind: "goToIndex", te };

  return { kind: "applyCursor", cursor: descendTo(planned, te, forkIndex) };
}
