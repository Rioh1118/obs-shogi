import type { BookMove } from "@/entities/book";
import { formatMoveSequence } from "@/shared/lib/shogi/moveText";

type BookMoveTexts = {
  move: string;
  ponder: string;
};

/**
 * 定跡の指し手と応手を日本語の表記にする。
 *
 * 変換できない指し手は USI の文字列のまま返す。定跡に応手がない場合は `—` を返す。
 */
export function bookMoveTexts(sfen: string | null, move: BookMove): BookMoveTexts {
  if (move.ponder) {
    const both = formatMoveSequence(sfen, [move.usiMove, move.ponder]);
    if (both.length === 2) {
      return { move: both[0].move, ponder: both[1].move };
    }
  }

  const only = formatMoveSequence(sfen, [move.usiMove]);

  return {
    move: only[0]?.move ?? move.usiMove,
    ponder: move.ponder ?? "—",
  };
}
