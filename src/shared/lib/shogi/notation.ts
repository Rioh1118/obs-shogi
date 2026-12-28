import { turnGlyph } from "@/shared/lib/turn";
import { attackersOf } from "@/shared/lib/shogi/attackers";
import type { ShogiBoard } from "@/shared/lib/shogi/board";
import { Color, type Kind } from "@/shared/lib/shogi/values";

const KIND_KAN: Record<Kind, string> = {
  FU: "歩",
  KY: "香",
  KE: "桂",
  GI: "銀",
  KI: "金",
  KA: "角",
  HI: "飛",
  OU: "玉",
  TO: "と",
  NY: "成香",
  NK: "成桂",
  NG: "成銀",
  UM: "馬",
  RY: "龍",
};

export function kindToKan(kind: Kind): string {
  return KIND_KAN[kind];
}

const ZEN_DIGITS = "０１２３４５６７８９";
const KAN_DIGITS = "〇一二三四五六七八九";

const RELATIVE_KAN: Record<string, string> = {
  L: "左",
  C: "直",
  R: "右",
  U: "上",
  M: "寄",
  D: "引",
  H: "打",
};

const SPECIAL_KAN: Record<string, string> = {
  TORYO: "投了",
  CHUDAN: "中断",
  SENNICHITE: "千日手",
  TIME_UP: "時間切れ",
  ILLEGAL_MOVE: "反則負け",
  "+ILLEGAL_ACTION": "先手反則負け",
  "-ILLEGAL_ACTION": "後手反則負け",
  JISHOGI: "持将棋",
  KACHI: "勝ち宣言",
  HIKIWAKE: "引き分け宣言",
  MATTA: "待った",
  TSUMI: "詰",
  FUZUMI: "不詰",
  ERROR: "エラー",
};

type NotatedMove = {
  color: Color;
  to?: { x: number; y: number };
  piece: Kind;
  same?: boolean;
  relative?: string;
  promote?: boolean;
};

/** JKF の1手の、日本語の表記（例: `☗７六歩`、`投了`）を返す。不明な `special` は、JKF の値のまま返す。 */
export function moveToReadableKifu(element: { move?: NotatedMove; special?: string }): string {
  if (element.special) return SPECIAL_KAN[element.special] ?? element.special;
  const move = element.move;
  if (!move) return "";
  let text: string = turnGlyph(move.color);
  text += move.same || !move.to ? "同　" : ZEN_DIGITS[move.to.x] + KAN_DIGITS[move.to.y];
  text += kindToKan(move.piece);
  if (move.relative)
    text += move.relative
      .split("")
      .map((c) => RELATIVE_KAN[c])
      .join("");
  if (move.promote != null) text += move.promote ? "成" : "不成";
  return text;
}

type Vector = { x: number; y: number };

const compare = (a: number, b: number) => (a === b ? 0 : a > b ? 1 : -1);

function heading(color: Color, to: Vector, from: Vector): Vector {
  const v = { x: compare(to.x, from.x), y: compare(to.y, from.y) };
  return color === Color.Black ? v : { x: -v.x, y: -v.y };
}

const vertical = (y: number) => (y === 0 ? "M" : y > 0 ? "D" : "U");
const horizontal = (x: number) => (x === 0 ? "C" : x > 0 ? "R" : "L");

/**
 * JKF の `relative` の値を返す。同じ升に移動できる同じ種類の駒が、他にない場合は `undefined` を返す。
 *
 * @param board 指し手を適用する前の局面。手番は、指す側にする
 */
export function relativeNotation(
  board: ShogiBoard,
  move: { from: Vector; to: Vector; piece: Kind },
): string | undefined {
  const candidates = attackersOf(board.toSFENString(), move.to, {
    color: board.turn,
    kind: move.piece,
  }).map((from) => heading(board.turn, move.to, from));
  if (candidates.length < 2) return undefined;
  const own = heading(board.turn, move.to, move.from);
  if (candidates.filter((c) => c.y === own.y).length === 1) return vertical(own.y);
  if (candidates.filter((c) => c.x === own.x).length === 1) {
    if ((move.piece === "UM" || move.piece === "RY") && own.x === 0) {
      return horizontal(candidates.some((c) => c.x < 0) ? 1 : -1);
    }
    return horizontal(own.x);
  }
  return own.x === 0 ? horizontal(own.x) : horizontal(own.x) + vertical(own.y);
}
