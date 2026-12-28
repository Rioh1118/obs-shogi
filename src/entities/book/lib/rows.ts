import type { BookLine, BookMove } from "@/entities/book/model/types";

/**
 * 指し手から定跡をたどった結果。`pending` は結果が届いていない状態、`failed` はたどる処理が失敗した
 * 状態である
 */
export type BookRowLine =
  { state: "pending" } | { state: "walked"; line: BookLine } | { state: "failed" };

export type BookRow = {
  move: BookMove;
  line: BookRowLine;
};

/** 表の並べ替えの基準。`book` は、定跡のファイルに記載されている順序である */
export type BookSortKey = "book" | "value" | "count" | "depth";

export type BookSort = {
  key: BookSortKey;
  /** 真の場合は大きい値を先に表示する。`key` が `book` の場合は使用しない */
  desc: boolean;
};

export const DEFAULT_BOOK_SORT: BookSort = { key: "book", desc: true };

/**
 * 並べ替えた新しい配列を返す。値がない行は、`desc` に関係なく最後にする。値が同じ行の順序は
 * 変更しない
 */
export function sortBookRows(rows: readonly BookRow[], sort: BookSort): BookRow[] {
  if (sort.key === "book") return [...rows];

  const valueOf = (row: BookRow): number | null => {
    const { value, count, depth } = row.move;
    if (sort.key === "value") return value;
    if (sort.key === "count") return count;
    return depth;
  };

  return [...rows].sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);

    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;

    return sort.desc ? right - left : left - right;
  });
}

/**
 * `key` の列の見出しを押した後の並び順を返す。別の列の場合は大きい順、同じ列の場合は逆の順にする
 */
export function nextBookSort(current: BookSort, key: BookSortKey): BookSort {
  if (key === "book") return DEFAULT_BOOK_SORT;
  if (current.key !== key) return { key, desc: true };
  return { key, desc: !current.desc };
}

/**
 * 出現回数のバーの長さを、`max` を 1 とする 0 から 1 の比で返す。`count` が `null` の場合と、
 * `max` が 0 以下の場合は 0 を返す
 */
export function countBarRatio(count: number | null, max: number): number {
  if (count === null || max <= 0) return 0;
  return Math.min(1, count / max);
}

/** 出現回数の最大値を返す。出現回数がある行がない場合は 0 を返す */
export function maxCount(rows: readonly BookRow[]): number {
  return rows.reduce(
    (max, row) => (row.move.count === null ? max : Math.max(max, row.move.count)),
    0,
  );
}

/**
 * 指し手に、`usiMove` が同じ `lines` の結果を設定した行を返す。結果がない指し手は `pending` にする
 */
export function attachLines(moves: readonly BookMove[], lines: readonly BookLine[]): BookRow[] {
  const byMove = new Map(lines.map((line) => [line.usiMove, line]));

  return moves.map((move) => {
    const line = byMove.get(move.usiMove);
    return {
      move,
      line: line ? { state: "walked" as const, line } : { state: "pending" as const },
    };
  });
}

export function pendingRows(moves: readonly BookMove[]): BookRow[] {
  return moves.map((move) => ({ move, line: { state: "pending" } }));
}

export function failedRows(moves: readonly BookMove[]): BookRow[] {
  return moves.map((move) => ({ move, line: { state: "failed" } }));
}
