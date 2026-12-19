import type { Color } from "@/shared/lib/shogi/values";
import type { JKFState } from "@/entities/kifu/model/jkf";
import {
  canDropOn,
  canSendToHand,
  dropFromHand,
  handCount,
  moveBetweenHands,
  movePieceOnBoard,
  pieceAt,
  sendToHand,
  type HandKind,
  type Square,
} from "@/entities/position/lib/positionDraft";

/**
 * 掴んでいるものと、それをどこから掴んだか
 *
 * 盤の駒は掴んでも盤に残してあるので、置くときに動かす駒を升で指す。
 * 駒台の駒は、種類とどちらの駒台かで指す。
 */
export type Held = { from: "square"; sq: Square } | { from: "hand"; kind: HandKind; color: Color };

/** 押した後の局面と掴んでいるもの。何も起きない押下では、渡した `state` と `held` をそのまま返す */
export type Pressed = { state: JKFState; held: Held | null };

/**
 * 盤の升を押した
 *
 * 何も掴んでいなければ掴む。掴んでいれば置く。同じ升をもう一度押したら離す。
 * 駒のある升へ駒台から置く押下は何も起こさない（画面は押す前に沈める）。
 */
export function pressSquareOn(state: JKFState, held: Held | null, sq: Square): Pressed {
  if (held === null) {
    return pieceAt(state, sq) ? { state, held: { from: "square", sq } } : { state, held };
  }

  if (held.from === "square") {
    if (held.sq.x === sq.x && held.sq.y === sq.y) return { state, held: null };
    return { state: movePieceOnBoard(state, held.sq, sq), held: null };
  }

  if (!canDropOn(state, sq)) return { state, held };
  return { state: dropFromHand(state, held.kind, held.color, sq), held: null };
}

/**
 * 駒台を押した
 *
 * `kind` は駒台の中の駒を押したときだけ来る。**掴んでいる間は見ない** ——
 * そのときの意味は「この駒台へ置く」なので、どの駒の上を押したかは関係ない。
 * 玉を駒台へ送る押下は何も起こさない（玉は駒台に載らない）。
 */
export function pressStandOn(
  state: JKFState,
  held: Held | null,
  color: Color,
  kind: HandKind | null,
): Pressed {
  if (held === null) {
    if (kind === null || handCount(state, color, kind) === 0) return { state, held };
    return { state, held: { from: "hand", kind, color } };
  }

  if (held.from === "square") {
    const piece = pieceAt(state, held.sq);
    if (!piece || !canSendToHand(piece)) return { state, held };
    return { state: sendToHand(state, held.sq, color), held: null };
  }

  if (held.color === color) return { state, held: null };
  return { state: moveBetweenHands(state, held.kind, held.color, color), held: null };
}
