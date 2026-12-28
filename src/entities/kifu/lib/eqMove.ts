export function eqMoveMinimal(a?: Partial<JKFMoveMove>, b?: Partial<JKFMoveMove>): boolean {
  if (!a || !b) return false;
  if (!a.to || !b.to) return false;

  if (a.to.x !== b.to.x || a.to.y !== b.to.y) return false;

  const aIsMove = !!a.from;
  const bIsMove = !!b.from;

  if (aIsMove !== bIsMove) return false;

  if (aIsMove) {
    if (!a.from || !b.from) return false;
    if (a.from.x !== b.from.x || a.from.y !== b.from.y) return false;

    const ap = a.promote === true;
    const bp = b.promote === true;
    return ap === bp;
  }

  return a.piece === b.piece;
}

export const eqMove = eqMoveMinimal;
import type { JKFMoveMove } from "@/entities/kifu/model/jkf";
