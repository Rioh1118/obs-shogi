import { doMove, formatMove, parseUSIPV, type Move } from "oxshogi";

/** 日本語表記になった1手 */
export type FormattedMove = {
  /** 例: `☗７六歩` */
  move: string;
  isBlack: boolean;
};

/**
 * 局面から指した手の列を、日本語表記にする。
 *
 * **局面を読めなければ空を返す。** 読めない手があれば、その手の前までを返す（前の読み手の tsshogi と同じ）。
 *
 * `sfen` に指し手の列（`moves …`）を付けないこと。手順はこちらの引数で渡す。
 */
export function formatMoveSequence(sfen: string | null, sfenMoves: string[]): FormattedMove[] {
  if (!sfen) return [];
  try {
    // 読めない手があれば、その手の前までを返す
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
