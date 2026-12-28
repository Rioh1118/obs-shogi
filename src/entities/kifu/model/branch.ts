import type { CursorPath, ForkPointer } from "@/entities/kifu/model/cursor";

declare const branchIndexBrand: unique symbol;

/**
 * 分岐の候補の位置。0は本譜、1以上は `forks[BranchIndex - 1]` の変化である。`forkIndex` とは
 * 1異なる。作成するのは、このファイルの変換の関数だけである
 */
export type BranchIndex = number & { readonly [branchIndexBrand]: true };

export const MAIN_LINE = 0 as BranchIndex;

/** 分岐の位置。`te` は変化が分かれる手数である。`forkPointers` は `te` より前の選択だけを含む */
export type BranchPointRef = {
  forkPointers: ForkPointer[];
  te: number;
};

export type SwapQuery = BranchPointRef & {
  a: BranchIndex;
  b: BranchIndex;
};

export type DeleteQuery = BranchPointRef & {
  target: BranchIndex;
};

/**
 * 変化の入れ替えと削除の結果。
 *
 * - `changed`: 棋譜を変更した場合は真
 * - `nextCursor`: 編集の後の位置。編集の関数に `cursor` を渡さなかった場合だけ `null` になる。
 *   編集した棋譜でその位置に到達できることは、`KifuPlayer` で確認していない
 */
export type BranchEditResult = {
  changed: boolean;
  nextCursor: CursorPath | null;
};

/**
 * 変化の表示の名前を返す。`forkIndex` が `undefined` の場合は「本譜」、`0` の場合は
 * 「変化1」になる。無効な値を渡しても、例外を発生させない
 */
export function branchLabel(forkIndex?: number): string {
  return forkIndex == null ? "本譜" : `変化${forkIndex + 1}`;
}

/**
 * `forks` の添字を返す。
 *
 * @throws {Error} `b` が本譜（`MAIN_LINE`）、負の値、整数ではない値の場合
 */
export function forkIndexFromBranchIndex(b: BranchIndex): number {
  if (!Number.isInteger(b) || b <= MAIN_LINE) {
    throw new Error(`branchIndex ${b} has no forkIndex`);
  }
  return b - 1;
}

/**
 * `forks` の添字を、分岐の候補の位置に変換する。
 *
 * @throws {Error} `forkIndex` が0以上の整数ではない場合
 */
export function branchIndexFromForkIndex(forkIndex: number): BranchIndex {
  if (!Number.isInteger(forkIndex) || forkIndex < 0) {
    throw new Error(`forkIndex ${forkIndex} is not a valid forks index`);
  }
  return (forkIndex + 1) as BranchIndex;
}

/**
 * `forks` の添字を返す。本譜の場合は `null` を返す。
 *
 * @throws {Error} `b` が負の値または整数ではない値の場合
 */
export function forkIndexOrNull(b: BranchIndex): number | null {
  return b === MAIN_LINE ? null : forkIndexFromBranchIndex(b);
}

/**
 * 選択を、分岐の候補の位置に変換する。`null` は本譜である。
 *
 * @throws {Error} `forkIndex` が `null` ではなく、0以上の整数でもない場合
 */
export function branchIndexFromSelection(forkIndex: number | null): BranchIndex {
  return forkIndex == null ? MAIN_LINE : branchIndexFromForkIndex(forkIndex);
}

/**
 * 一覧で1つ上、または1つ下の位置を返す。範囲を検査しないので、一覧の先頭と末尾では、存在しない
 * 候補の位置を返す。範囲の外の値は、`swapBranchesInKifu` と `deleteBranchInKifu` が例外にする
 */
export function neighborBranchIndex(b: BranchIndex, dir: "up" | "down"): BranchIndex {
  return (dir === "up" ? b - 1 : b + 1) as BranchIndex;
}

/**
 * `b` より前の候補を1つ削除した後の、`b` の位置を返す。範囲を検査しない。`b` が本譜の場合は、無効な
 * 負の値を返す
 */
export function branchIndexAfterRemoval(b: BranchIndex): BranchIndex {
  return (b - 1) as BranchIndex;
}
