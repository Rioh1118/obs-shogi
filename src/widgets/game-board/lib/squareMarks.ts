import type { SelectedPosition } from "@/entities/game";
import { squareMark } from "@/entities/position/lib/boardMarks";
import { squareKey, type Square } from "@/entities/position/lib/positionDraft";
import type { useTrialRearrange } from "@/features/trial-board";

type TrialRearrange = NonNullable<ReturnType<typeof useTrialRearrange>>;
type MoveTarget = { to: Square };

export type PlayMarks = { isSelected: boolean; isReachable: boolean; isLastMove: boolean };

export type RearrangeMarks = ReturnType<typeof squareMark> & {
  /** 規則に反する駒がある升。 */
  illegal: boolean;
};

/** 指し手を指す場合の、升ごとの表示を返す関数を作成する。 */
export function playMarksOf(
  selected: SelectedPosition | null,
  legalMoves: readonly MoveTarget[],
  lastMove: MoveTarget | null,
): (sq: Square) => PlayMarks {
  const reachable = new Set(legalMoves.map((move) => squareKey(move.to)));
  const lastTo = lastMove && squareKey(lastMove.to);
  const selectedKey = selected?.type === "square" ? squareKey(selected) : null;

  return (sq) => {
    const key = squareKey(sq);
    return {
      isSelected: key === selectedKey,
      isReachable: reachable.has(key),
      isLastMove: key === lastTo,
    };
  };
}

/** 検討盤の局面を編集している間の、升ごとの表示を返す関数を作成する。 */
export function rearrangeMarksOf(
  { position, held, inspection }: Pick<TrialRearrange, "position" | "held" | "inspection">,
  hovered: Square | null,
): (sq: Square) => RearrangeMarks {
  return (sq) => ({
    ...squareMark(position, held, hovered, sq),
    illegal: inspection.illegalSquares.has(squareKey(sq)),
  });
}
