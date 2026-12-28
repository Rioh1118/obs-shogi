import type { Color, Kind, RawKind } from "@/shared/lib/shogi/values";

/**
 * 棋譜。JKF（JSON 棋譜フォーマット）の形式である。仕様は
 * https://github.com/na2hiro/json-kifu-format の README にある
 */
export type JKFData = {
  header: { [key: string]: string };
  initial?: { preset: string; data?: JKFState };
  moves: JKFMove[];
};

/**
 * 局面。JKF の `initial.data` の形式である。`board` は、1つ目の添字が筋、2つ目の添字が段で、
 * どちらも0が1筋または1段を表す。`hands` は、先手、後手の順である
 */
export type JKFState = {
  color: Color;
  board: JKFPiece[][];
  hands: [JKFHand, JKFHand];
};

export type JKFHand = { [kind in RawKind]: number };

/** 盤の升。駒がない升は `{}` である */
export type JKFPiece = { color?: Color; kind?: Kind };

/** 指し手。持ち駒を打つ手には `from` がない */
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

/**
 * 棋譜の1つの要素。`moves` の先頭の要素は開始局面で、`move` がない。`forks` の要素は、この要素の
 * 代わりに指す変化の手順で、先頭がこの要素と同じ手数である
 */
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

/** 変化に最初の手があるかどうかを返す。偽の変化は、棋譜の読み込みと変化の編集で使用できない */
export function isUsableFork(fork: JKFMove[] | undefined): boolean {
  return !!fork && fork.length > 0 && fork[0] != null;
}

export function isValidJKFSpecial(s: string): s is JKFSpecialType {
  return Object.values(JKFSpecial).includes(s as JKFSpecialType);
}
