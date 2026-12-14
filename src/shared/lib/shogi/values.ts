/**
 * 盤の値の型。画面とロジックはライブラリの型でなくこちらを読む。
 *
 * 値は JKF と同じ（先手 0・後手 1、駒は `FU` などの2文字、升は筋 `x` と段 `y`）。棋譜と盤を読む
 * ライブラリ（`shogi.js`・`json-kifu-format`）の値はそのまま代入できる。ライブラリを替えるときは、
 * 値を作る側（`entities/kifu/lib`・`entities/game/lib`・`entities/position/lib`）で写す。
 */

/** 先手と後手。`Color.Black` は `0` なので、真偽で判定しない */
export const Color = { Black: 0, White: 1 } as const;
export type Color = (typeof Color)[keyof typeof Color];

/** 持ち駒にできる駒の種類 */
export type RawKind = "FU" | "KY" | "KE" | "GI" | "KI" | "KA" | "HI";

/** 駒の種類。成った駒を含む */
export type Kind = RawKind | "OU" | "TO" | "NY" | "NK" | "NG" | "UM" | "RY";

/** 盤の升。`x` が筋、`y` が段で、どちらも 1〜9 */
type Square = { x: number; y: number };

/** 盤の上の1手。`from` が無ければ打つ手 */
export type BoardMove = {
  from?: Square;
  to: Square;
  kind?: Kind;
  color?: Color;
};
