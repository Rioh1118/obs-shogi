import { createMoveByUSI, doMove, isValidSFEN, positionFromSFEN } from "oxshogi";

/**
 * 手番の側の指し手が全部王手であるかどうかを返す。最後の局面が詰みであるかどうかは検査しない。
 *
 * 指し手がない場合と、指せない手を含む場合は、偽を返す。
 */
export function everyAttackGivesCheck(sfen: string, usiMoves: readonly string[]): boolean {
  if (!isValidSFEN(sfen) || usiMoves.length === 0) return false;

  let position = sfen;
  return usiMoves.every((usi, at) => {
    const move = createMoveByUSI(position, usi);
    const next = move && doMove(position, move);
    if (!next) return false;
    position = next;
    return at % 2 === 1 || positionFromSFEN(next)?.checked === true;
  });
}
