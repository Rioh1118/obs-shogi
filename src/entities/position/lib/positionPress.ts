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

/** 選択している駒と、その駒があった場所。盤の駒は、選択している間も `JKFState` の盤に残る */
export type Held = { from: "square"; sq: Square } | { from: "hand"; kind: HandKind; color: Color };

/**
 * 押した後の局面と、選択している駒。何も変わらない場合は、渡された `state` と `held` をそのまま
 * 返す。
 */
export type Pressed = { state: JKFState; held: Held | null };

/**
 * 盤の升を押した結果を返す。`state` は変更しない。
 *
 * 駒を選択していない場合は、升の駒を選択する。選択している場合は、その駒を升に移動する。同じ升を
 * 押すと、選択を解除する。駒がある升に持ち駒を配置する操作では、何も変わらない。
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
 * 駒台を押した結果を返す。`state` は変更しない。`color` は押した駒台、`kind` は押した駒の種類で、
 * 駒ではない場所を押した場合は `null` を渡す。
 *
 * 駒を選択している場合は、`kind` を使用しないで、その駒を押した駒台に移動する。玉を選択している
 * 場合は、何も変わらない。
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
