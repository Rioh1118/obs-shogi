import { listLegalMoves, type Move } from "oxshogi";

import {
  colorOfOxColor,
  pieceTypeOfKind,
  squareOfOxSquare,
} from "@/shared/lib/shogi/oxshogiValues";
import type { BoardMove, Color, Kind } from "@/shared/lib/shogi/values";

type Square = { x: number; y: number };

type Promotion = "never" | "optional" | "forced";

/** `promotion` は、成ることを選択できる手が `optional`、成る必要がある手が `forced`、成れない手が `never` である */
export type LegalBoardMove = BoardMove & { readonly promotion: Promotion };

function promotionOf(moves: readonly Move[]): Promotion {
  const promotes = moves.some((move) => move.promote);
  const stays = moves.some((move) => !move.promote);
  if (promotes && stays) return "optional";
  return promotes ? "forced" : "never";
}

function sameSquare(a: Square, b: Square): boolean {
  return a.x === b.x && a.y === b.y;
}

/** `from` の駒の合法手を、移動先ごとに1件返す。手番ではない側の駒と、駒がない升では、空の配列を返す。 */
export function legalMovesFrom(sfen: string, from: Square): LegalBoardMove[] {
  const byDestination = new Map<string, { to: Square; moves: Move[] }>();
  for (const move of listLegalMoves(sfen)) {
    if (typeof move.from === "string" || !sameSquare(squareOfOxSquare(move.from), from)) continue;
    const to = squareOfOxSquare(move.to);
    const key = `${to.x},${to.y}`;
    const entry = byDestination.get(key) ?? { to, moves: [] };
    entry.moves.push(move);
    byDestination.set(key, entry);
  }
  return [...byDestination.values()].map(({ to, moves }) => ({
    from,
    to,
    promotion: promotionOf(moves),
  }));
}

/** 持ち駒を打つ合法手を返す。`color` が手番ではない場合は、空の配列を返す。 */
export function legalDropsOf(sfen: string, color: Color, kind: Kind): LegalBoardMove[] {
  const pieceType = pieceTypeOfKind(kind);
  return listLegalMoves(sfen)
    .filter((move) => move.from === pieceType && colorOfOxColor(move.color) === color)
    .map((move) => ({
      to: squareOfOxSquare(move.to),
      color,
      kind,
      promotion: "never",
    }));
}
