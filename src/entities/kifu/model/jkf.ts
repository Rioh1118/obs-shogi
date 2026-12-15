import type { Color, Kind, RawKind } from "@/shared/lib/shogi/values";

/**
 * JSON 棋譜フォーマット（JKF）の型。仕様は https://github.com/na2hiro/json-kifu-format の README。
 *
 * 画面は棋譜をこの形で持つ。読み手（oxshogi の `exportJKF`）が作り、保存で Rust へ送る。
 */
export type JKFData = {
  header: { [key: string]: string };
  initial?: { preset: string; data?: JKFState };
  moves: JKFMove[];
};

/** 局面（`initial.data`）。`board` は筋（1〜9）ごとの段（1〜9）の並び */
export type JKFState = {
  color: Color;
  board: JKFPiece[][];
  hands: [JKFHand, JKFHand];
};

export type JKFHand = { [kind in RawKind]: number };

/** 盤の升。空の升は `{}` */
export type JKFPiece = { color?: Color; kind?: Kind };

/** 指し手。`from` が無ければ打つ手 */
export type JKFMoveMove = {
  color: Color;
  from?: JKFPlace;
  to?: JKFPlace;
  piece: Kind;
  same?: boolean;
  promote?: boolean;
  capture?: Kind;
  relative?: string;
};

/** 棋譜の1要素。先頭（添字 0）は開始局面で、`move` を持たない */
export type JKFMove = {
  comments?: string[];
  move?: JKFMoveMove;
  time?: { now: JKFTime; total: JKFTime };
  special?: string;
  forks?: JKFMove[][];
};

export type JKFTime = { h?: number; m: number; s: number };

export type JKFPlace = { x: number; y: number };

export type InitialPresetString =
  | "HIRATE"
  | "KY"
  | "KY_R"
  | "KA"
  | "HI"
  | "HIKY"
  | "2"
  | "3"
  | "4"
  | "5"
  | "5_L"
  | "6"
  | "8"
  | "10"
  | "OTHER";

export const JKFSpecial = {
  TORYO: "TORYO",
  JISHOGI: "JISHOGI",
  SENNICHITE: "SENNICHITE",
  TSUMI: "TSUMI",
  FUZUMI: "FUZUMI",
  TIME_UP: "TIME_UP",
  CHUDAN: "CHUDAN",
  KACHI: "KACHI",
} as const;

export type JKFSpecialType = (typeof JKFSpecial)[keyof typeof JKFSpecial];

/**
 * 中身のある変化か
 *
 * `forks` の要素が空配列でも先頭が null でも、`fork[0]` を読む側は同じように壊れる。
 * 落とす側（`sanitizeJkf`）と弾く側（`branchEdit` / `buildNextOptions`）で条件が
 * ずれないよう、判定はここ1つにする。
 */
export function isUsableFork(fork: JKFMove[] | undefined): boolean {
  return !!fork && fork.length > 0 && fork[0] != null;
}

export function isValidJKFSpecial(s: string): s is JKFSpecialType {
  return Object.values(JKFSpecial).includes(s as JKFSpecialType);
}
