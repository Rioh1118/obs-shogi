import type { StreamRow } from "@/entities/game";
import {
  branchIndexFromSelection,
  branchLabel,
  type BranchIndex,
} from "@/entities/kifu/model/branch";

/** 分岐メニューの1項目。`forkIndex` の `null` は本譜である。 */
export type ForkOption = {
  forkIndex: number | null;
  branchIndex: BranchIndex;
  label: string;
  move: string;
  isSelected: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
};

/** 分岐メニューの項目を、本譜、変化の番号の順に返す。 */
export function forkOptionsOf(row: StreamRow): ForkOption[] {
  const moves = [row.mainText, ...row.forkTexts];
  return moves.map((move, position) => {
    const forkIndex = position === 0 ? null : position - 1;
    return {
      forkIndex,
      branchIndex: branchIndexFromSelection(forkIndex),
      label: branchLabel(forkIndex ?? undefined),
      move: move || "(手がありません)",
      isSelected: row.selectedForkIndex === forkIndex,
      canMoveUp: position > 0,
      canMoveDown: position < moves.length - 1,
    };
  });
}

/** 行に表示していない方の指し手を、本譜、変化の番号の順に返す。 */
export function otherMovesOf(row: StreamRow): string[] {
  return [row.mainText, ...row.forkTexts].filter(
    (_, position) => position !== (row.selectedForkIndex ?? -1) + 1,
  );
}
