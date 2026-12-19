import { listAttackersByPiece } from "oxshogi";

import {
  oxColorOfColor,
  pieceTypeOfKind,
  squareOfOxSquare,
} from "@/shared/lib/shogi/oxshogiValues";
import type { Color, Kind } from "@/shared/lib/shogi/values";

type Square = { x: number; y: number };

/**
 * 局面 `sfen` で、`color` の `kind` のうち升 `to` へ動ける駒の升。判定は oxshogi の
 * `listAttackersByPiece` で、王手の放置は見ない。`to` に自分の駒があっても数える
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
