import { positionFromSFEN } from "oxshogi";

/** 手番の側の玉に王手がかかっているか。局面を読めなければ `false` */
export function isSideToMoveInCheck(sfen: string): boolean {
  try {
    return positionFromSFEN(sfen)?.checked === true;
  } catch {
    return false;
  }
}
