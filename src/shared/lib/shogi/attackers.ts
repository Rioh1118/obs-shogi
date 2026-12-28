import { listAttackersByPiece } from "oxshogi";

import {
  oxColorOfColor,
  pieceTypeOfKind,
  squareOfOxSquare,
} from "@/shared/lib/shogi/oxshogiValues";
import type { Color, Kind } from "@/shared/lib/shogi/values";

type Square = { x: number; y: number };

/**
 * `piece` と同じ側の、同じ種類の駒のうち、`to` に移動できる駒の升を返す。
 *
 * 王手を放置する移動と、`to` に自分の駒がある移動を含む。
 */
export function attackersOf(
  sfen: string,
  to: Square,
  piece: { color: Color; kind: Kind },
): Square[] {
  return listAttackersByPiece(
    sfen,
    { file: to.x, rank: to.y },
    { color: oxColorOfColor(piece.color), type: pieceTypeOfKind(piece.kind) },
  ).map(squareOfOxSquare);
}
