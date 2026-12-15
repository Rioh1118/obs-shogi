import { turnGlyph } from "@/shared/lib/turn";
import type { ShogiBoard } from "./board";
import { Color, type Kind } from "./values";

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

/** 駒の種類の漢字（`成香` などは2字） */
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

/** JKF の `special` の語の読み。無い語はそのまま出す */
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

/**
 * 棋譜の1要素の読み（先手の７六歩、後手の同　銀、`投了`）。
 *
 * 手の欄は JKF のまま読む。相対の表記（`relative`）と成り（`promote`）は、書いてあれば足す。
 */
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

/** `color` の側にとって、`place` が敵陣（成れる所）か */
export function isInPromotionZone(place: { x: number; y: number }, color: Color): boolean {
  return color === Color.Black ? place.y <= 3 : place.y >= 7;
}

type Vector = { x: number; y: number };

const compare = (a: number, b: number) => (a === b ? 0 : a > b ? 1 : -1);

/** 動いた向き（-1・0・1）を、指す側から見た向きにする */
function heading(color: Color, to: Vector, from: Vector): Vector {
  const v = { x: compare(to.x, from.x), y: compare(to.y, from.y) };
  return color === Color.Black ? v : { x: -v.x, y: -v.y };
}

const vertical = (y: number) => (y === 0 ? "M" : y > 0 ? "D" : "U");
const horizontal = (x: number) => (x === 0 ? "C" : x > 0 ? "R" : "L");

/**
 * 盤の上の手の相対の表記（JKF の `relative`。`U`・`D`・`M`・`L`・`R`・`C` の並び）。
 *
 * 同じ升へ動ける同じ種類の駒が2つ以上あるときだけ返す。`board` は指す前の局面で、手番が指す側。
 */
export function relativeNotation(
  board: ShogiBoard,
  move: { from: Vector; to: Vector; piece: Kind },
): string | undefined {
  const candidates = board
    .getMovesTo(move.to.x, move.to.y, move.piece)
    .map((m) => heading(board.turn, m.to, m.from));
  if (candidates.length < 2) return undefined;
  const own = heading(board.turn, move.to, move.from);
  if (candidates.filter((c) => c.y === own.y).length === 1) return vertical(own.y);
  if (candidates.filter((c) => c.x === own.x).length === 1) {
    // 馬と龍の「直」は無い。真っすぐ動くときは、もう1枚の居る側と反対の左右で言う
    if ((move.piece === "UM" || move.piece === "RY") && own.x === 0) {
      return horizontal(candidates.some((c) => c.x < 0) ? 1 : -1);
    }
    return horizontal(own.x);
  }
  return own.x === 0 ? horizontal(own.x) : horizontal(own.x) + vertical(own.y);
}
