import { doMove, formatMove, parseUSIPV, type Move } from "oxshogi";

export type FormattedMove = {
  /** 例: `☗７六歩` */
  move: string;
  isBlack: boolean;
};

/**
 * USI の指し手の列を、日本語の表記に変換する。
 *
 * 解釈できない指し手がある場合は、その前の指し手までを返す。局面を解釈できない場合は、空の配列を返す。
 *
 * @param sfen 開始局面。`moves` を含まない SFEN にする
 */
export function formatMoveSequence(sfen: string | null, sfenMoves: string[]): FormattedMove[] {
  if (!sfen) return [];
  try {
    const { moves } = parseUSIPV(sfen, sfenMoves);
    const formatted: FormattedMove[] = [];
    let position = sfen;
    let lastMove: Move | undefined;
    for (const move of moves) {
      formatted.push({
        move: formatMove(position, move, lastMove ? { lastMove } : null),
        isBlack: move.color === "black",
      });
      const next = doMove(position, move);
      if (next === undefined) break;
      position = next;
      lastMove = move;
    }
    return formatted;
  } catch (err) {
    console.warn("[SFEN_CONVERTER] parse failed", {
      err: String(err),
      sfen: JSON.stringify(sfen),
      moves: sfenMoves.map((m) => JSON.stringify(m)),
    });
    return [];
  }
}
