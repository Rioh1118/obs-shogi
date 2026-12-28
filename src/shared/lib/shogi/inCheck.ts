import { positionFromSFEN } from "oxshogi";

/** 手番の側の玉に、王手がかかっているかどうかを返す。解釈できない SFEN では、偽を返す。 */
export function isSideToMoveInCheck(sfen: string): boolean {
  try {
    return positionFromSFEN(sfen)?.checked === true;
  } catch {
    return false;
  }
}
