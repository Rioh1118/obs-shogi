import type { Kind } from "@/shared/lib/shogi/values";

/** 駒台に表示する1つの駒。`count` が2以上の場合は枚数を表示する。 */
export type HandItem = { kind: Kind; count: number };

export type HandRows = [HandItem[], HandItem[], HandItem[], HandItem[]];

const ORDER: readonly Kind[] = ["HI", "KA", "KI", "GI", "KY", "KE", "FU"];

const MAX_SINGLES = 12;

const ONE_ROW = 3;

const KINDS_PER_ROW = 2;

function rankRow(kinds: readonly Kind[]): number {
  const has = (...ranks: Kind[]) => kinds.some((kind) => ranks.includes(kind));

  if (has("HI", "KA")) return 0;
  if (has("KI", "GI")) return 1;
  if (has("KY", "KE")) return 2;
  return 3;
}

/** 持ち駒を種類ごとに1つにして、強い駒の順に返す。 */
export function stackHand(pieces: readonly Kind[]): HandItem[] {
  const counts = new Map<Kind, number>();
  for (const kind of pieces) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return ORDER.flatMap((kind) => {
    const count = counts.get(kind);
    return count === undefined ? [] : [{ kind, count }];
  });
}

/**
 * 持ち駒を、駒台の上から順に、強い駒から4つの行に配置する。
 *
 * 12枚までは1枚ずつ配置する。12枚を超える場合は `isGrouped` が true になり、駒の種類ごとに1つにする。
 * 3枚以下の場合は、全部を1つの行に配置する。行は、最も強い駒の種類で決定する。
 * 行の順序は先手の駒台の順序である。後手の駒台では、呼び出し側が反対の順序にする。
 */
export function arrangeHand(pieces: readonly Kind[]): { rows: HandRows; isGrouped: boolean } {
  const stacks = stackHand(pieces);
  const kinds = stacks.map(({ kind }) => kind);
  const isGrouped = pieces.length > MAX_SINGLES;
  const items = isGrouped
    ? stacks
    : stacks.flatMap(({ kind, count }) =>
        Array.from({ length: count }, () => ({ kind, count: 1 })),
      );

  const rows: HandRows = [[], [], [], []];
  if (!isGrouped && items.length <= ONE_ROW) {
    rows[rankRow(kinds)] = items;
    return { rows, isGrouped };
  }

  const perRow = isGrouped ? KINDS_PER_ROW : Math.max(KINDS_PER_ROW, Math.ceil(items.length / 4));
  items.forEach((item, i) => rows[Math.floor(i / perRow)].push(item));
  return { rows, isGrouped };
}

/** 同じ種類の駒を区別する番号（0から）を、行の順序で付ける。 */
export function numberPieces(rows: readonly HandItem[][]): (HandItem & { nth: number })[][] {
  const seen = new Map<Kind, number>();
  return rows.map((row) =>
    row.map((item) => {
      const nth = seen.get(item.kind) ?? 0;
      seen.set(item.kind, nth + 1);
      return { ...item, nth };
    }),
  );
}
