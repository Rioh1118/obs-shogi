import { createMoveByUSI, doMove, isValidSFEN, positionFromSFEN } from "oxshogi";

/**
 * 局面の手番の側が、自分の手で毎回王手をかけ続ける手順か。
 *
 * 途中で指せない手があれば偽。最後の局面が詰んでいるかは見ない
 */
export function everyAttackGivesCheck(sfen: string, usiMoves: readonly string[]): boolean {
  if (!isValidSFEN(sfen) || usiMoves.length === 0) return false;

  let position = sfen;
  return usiMoves.every((usi, at) => {
    const move = createMoveByUSI(position, usi);
    const next = move && doMove(position, move);
    if (!next) return false;
    position = next;
    // 奇数手目が攻め方。指した後の手番（受け方）の玉に王手がかかっているか
    return at % 2 === 1 || positionFromSFEN(next)?.checked === true;
  });
}
