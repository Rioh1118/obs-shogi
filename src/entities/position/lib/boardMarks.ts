import type { Color } from "@/shared/lib/shogi/values";
import type { JKFState } from "@/entities/kifu/model/jkf";
import {
  HAND_KINDS,
  canDropOn,
  canSendToHand,
  handCount,
  pieceAt,
  type Square,
} from "@/entities/position/lib/positionDraft";
import type { Held } from "@/entities/position/lib/positionPress";

type SquareMark = {
  blocked: boolean;
  takes: boolean;
  swaps: boolean;
};

type StandMark = {
  drop: boolean;
  blocked: boolean;
  dest: boolean;
};

const isSameSquare = (a: Square, b: Square): boolean => a.x === b.x && a.y === b.y;

function overlapPreview(
  state: JKFState,
  held: Held | null,
  hovered: Square | null,
): { moving: Color; target: Square; swaps: boolean } | null {
  if (held?.from !== "square" || hovered === null) return null;
  if (isSameSquare(held.sq, hovered)) return null;

  const moving = pieceAt(state, held.sq);
  const there = pieceAt(state, hovered);
  if (!moving || !there) return null;

  return { moving: moving.color, target: hovered, swaps: !canSendToHand(there) };
}

/**
 * 開始局面の作成で、升 `sq` に付ける表示を返す。`hovered` はポインタが重なっている升である。
 *
 * - `blocked`: 選択している持ち駒を配置できない升
 * - `takes`: 押すと、升の駒が駒台に移動する
 * - `swaps`: 押すと、選択している駒と位置が入れ替わる
 */
export function squareMark(
  state: JKFState,
  held: Held | null,
  hovered: Square | null,
  sq: Square,
): SquareMark {
  const preview = overlapPreview(state, held, hovered);
  const swaps =
    preview !== null &&
    preview.swaps &&
    (isSameSquare(preview.target, sq) || (held?.from === "square" && isSameSquare(held.sq, sq)));

  return {
    blocked: held?.from === "hand" && !canDropOn(state, sq),
    takes: preview !== null && !preview.swaps && isSameSquare(preview.target, sq),
    swaps,
  };
}

/**
 * 開始局面の作成で、`color` の駒台に付ける表示を返す。
 *
 * - `drop`: 選択している駒の移動先になる
 * - `blocked`: 押しても何も変わらない。`drop` の否定ではなく、駒を選択していない場合は、持ち
 *   駒があると両方が `false` になる
 * - `dest`: `hovered` の升を押すと、その升の駒がこの駒台に移動する
 */
export function standMark(
  state: JKFState,
  held: Held | null,
  hovered: Square | null,
  color: Color,
): StandMark {
  const preview = overlapPreview(state, held, hovered);
  const dest = preview !== null && !preview.swaps && preview.moving === color;

  if (held === null) {
    const empty = HAND_KINDS.every((kind) => handCount(state, color, kind) === 0);
    return { drop: false, blocked: empty, dest };
  }

  if (held.from === "square") {
    const piece = pieceAt(state, held.sq);
    const sendable = piece !== null && canSendToHand(piece);
    return { drop: sendable, blocked: !sendable, dest };
  }

  return { drop: true, blocked: false, dest };
}
