import type { Color, Kind } from "@/shared/lib/shogi/values";
import type { ShogiBoard } from "@/shared/lib/shogi/board";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { StandardMoveFormat } from "@/entities/game/model/types";
import { legalDropsOf, legalMovesFrom } from "@/shared/lib/shogi/legalMoves";

const RANK = ["a", "b", "c", "d", "e", "f", "g", "h", "i"] as const;

const DROP_LETTER: Partial<Record<Kind, string>> = {
  FU: "P",
  KY: "L",
  KE: "N",
  GI: "S",
  KI: "G",
  KA: "B",
  HI: "R",
};

const DROP_KIND = Object.fromEntries(
  Object.entries(DROP_LETTER).map(([kind, letter]) => [letter, kind as Kind]),
);

const USI_DROP = /^([PLNSGBR])\*([1-9])([a-i])$/;

const USI_BOARD_MOVE = /^([1-9])([a-i])([1-9])([a-i])(\+?)$/;

function toUsiSquare(x: number, y: number): string | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 1 || x > 9 || y < 1 || y > 9) return null;
  return `${x}${RANK[y - 1]}`;
}

function rankOf(rank: string): number {
  return RANK.indexOf(rank as (typeof RANK)[number]) + 1;
}

export function isUsiMove(text: string): boolean {
  return USI_DROP.test(text) || USI_BOARD_MOVE.test(text);
}

/**
 * 盤で決定した指し手を USI の表記に変換する。升が盤の範囲の外の場合と、打つことができない駒（玉、
 * 成り駒）を打つ手の場合は `null` を返す。合法手であるかは検査しない。
 */
export function toUsiMove(move: StandardMoveFormat): string | null {
  const to = toUsiSquare(move.to.x, move.to.y);
  if (to === null) return null;

  if (move.from === undefined) {
    const dropped = DROP_LETTER[move.piece];
    return dropped === undefined ? null : `${dropped}*${to}`;
  }

  const from = toUsiSquare(move.from.x, move.from.y);
  if (from === null) return null;

  return `${from}${to}${move.promote === true ? "+" : ""}`;
}

/**
 * USI の表記を、棋譜に追加できる指し手に変換する。`shogi` には、その手を指す直前の局面を渡す。USI
 * の表記は、盤の駒を動かす手の駒の種類を含まないので、`shogi` の升から取得する。
 *
 * 表記を読み取れない場合と、`shogi` の局面で `color` の合法手ではない場合は `null` を返す。
 *
 * 戻り値の `promote` のキーは、成ることができる手だけに追加する。JKF では `false` が不成を
 * 表すので、成ることができない手に追加すると、棋譜の表記に「不成」が付く。
 */
export function fromUsiMove(
  usiMove: string,
  shogi: ShogiBoard,
  color: Color,
): StandardMoveFormat | null {
  const drop = USI_DROP.exec(usiMove);
  if (drop !== null) {
    const piece = DROP_KIND[drop[1]];
    if (piece === undefined) return null;
    const to = { x: Number(drop[2]), y: rankOf(drop[3]) };
    const playable = legalDropsOf(shogi.toSFENString(), color, piece).some((legal) =>
      sameSquare(legal.to, to),
    );
    return playable ? { to, piece, color } : null;
  }

  const move = USI_BOARD_MOVE.exec(usiMove);
  if (move === null) return null;

  const from = { x: Number(move[1]), y: rankOf(move[2]) };
  const moved = shogi.get(from.x, from.y);
  if (!moved || moved.color !== color) return null;

  const to = { x: Number(move[3]), y: rankOf(move[4]) };
  const promoted = move[5] === "+";
  const legal = legalMovesFrom(shogi.toSFENString(), from).find((candidate) =>
    sameSquare(candidate.to, to),
  );
  if (legal === undefined) return null;
  if (promoted ? legal.promotion === "never" : legal.promotion === "forced") return null;

  return {
    from,
    to,
    piece: moved.kind,
    color,
    ...(legal.promotion === "never" ? {} : { promote: promoted }),
  };
}

function sameSquare(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * `player` が開始局面から現在の位置までにたどった手順を、USI の表記で返す。投了などの、USI の表記に
 * 変換できない手を含む場合は `null` を返す。
 */
export function lineUsiMoves(player: KifuPlayer): string[] | null {
  const moves: string[] = [];

  for (let te = 1; te <= player.tesuu; te++) {
    const move = player.getMove(te);
    if (move === undefined) return null;

    const usiMove = toUsiMove(move as StandardMoveFormat);
    if (usiMove === null) return null;
    moves.push(usiMove);
  }

  return moves;
}

/**
 * `a` の全部の要素が、`b` の先頭から同じ順序で一致するかを返す。長さが同じ場合も `true` になる。
 */
export function isPrefixOf(a: readonly string[], b: readonly string[]): boolean {
  return a.length <= b.length && a.every((move, i) => move === b[i]);
}
