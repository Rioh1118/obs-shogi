import { listLegalMoves, type Move } from "oxshogi";

import {
  colorOfOxColor,
  pieceTypeOfKind,
  squareOfOxSquare,
} from "@/shared/lib/shogi/oxshogiValues";
import type { BoardMove, Color, Kind } from "@/shared/lib/shogi/values";

type Square = { x: number; y: number };

/**
 * 成れるか。`optional` は成るか成らないかを選べる手、`forced` は成るしかない手（行き所が無くなる）、
 * `never` は成れない手。打つ手は常に `never`
 */
type Promotion = "never" | "optional" | "forced";

/**
 * 盤で指せる手と、成れるか。判定は oxshogi の `listLegalMoves`（王手の放置・打ち歩詰め・二歩・
 * 行き所の無い駒を除く）で、ここは手を盤の手の形へ写すだけ。
 */
export type LegalBoardMove = BoardMove & { readonly promotion: Promotion };

/**
 * 同じ行き先の成る手と成らない手から、成れるかを決める。oxshogi は成れる手を
 * 成る手と成らない手の2つで返し、成るしかない手は成る手だけを返す
 */
function promotionOf(moves: readonly Move[]): Promotion {
  const promotes = moves.some((move) => move.promote);
  const stays = moves.some((move) => !move.promote);
  if (promotes && stays) return "optional";
  return promotes ? "forced" : "never";
}

function sameSquare(a: Square, b: Square): boolean {
  return a.x === b.x && a.y === b.y;
}

/** 局面 `sfen` で、`from` の駒が指せる手。手番でない側の駒や空の升なら空 */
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

/** 局面 `sfen` で、`color` の駒台の `kind` を打てる手。`color` が手番でなければ空 */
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
