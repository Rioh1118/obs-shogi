import type { JKFMoveMove } from "@/entities/kifu/model/jkf";
import type { BoardMove, Color, Kind } from "@/shared/lib/shogi/values";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { StandardMoveFormat } from "@/entities/game/model/types";

export function fromIMove(
  move: BoardMove,
  piece: Kind,
  color: Color,
  promote?: boolean,
): StandardMoveFormat {
  return {
    from: move.from,
    to: move.to,
    piece: move.kind ?? piece,
    promote,
    color: move.color ?? color,
  };
}

/**
 * 盤で決定した指し手を JKF の指し手に変換する。`promote` が `undefined` の場合は、`promote` の
 * キーを追加しない。
 *
 * JKF の `promote` は、`true` が成り、`false` が不成、キーがない場合がどちらでもないことを表す
 * （json-kifu-format の README）。
 */
export function toIMoveMoveFormat(move: StandardMoveFormat): JKFMoveMove {
  return {
    from: move.from,
    to: move.to,
    piece: move.piece,
    color: move.color,
    ...(move.promote !== undefined ? { promote: move.promote } : {}),
  };
}

export function lastMoveHighlight(player: KifuPlayer): BoardMove | null {
  if (player.tesuu === 0) return null;
  const move = player.getMove();
  if (!move || !move.to) return null;
  return { from: move.from, to: move.to, kind: move.piece, color: move.color };
}

export function standardMoveOf(move: JKFMoveMove | undefined): StandardMoveFormat | undefined {
  if (!move?.to) return undefined;
  return {
    from: move.from,
    to: move.to,
    piece: move.piece,
    color: move.color,
    ...(move.promote !== undefined ? { promote: move.promote } : {}),
  };
}
