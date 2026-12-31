import type { Kind, RawKind } from "@/shared/lib/shogi/values";

/** 駒台に表示する1つの駒。`count` が2以上の場合は枚数を表示する。 */
export type HandItem = { kind: RawKind; count: number };

const ORDER: readonly RawKind[] = ["HI", "KA", "KI", "GI", "KY", "KE", "FU"];

/** 持ち駒を種類ごとに1つにして、強い駒の順に返す。 */
export function stackHand(pieces: readonly Kind[]): HandItem[] {
  const counts = new Map<Kind, number>();
  for (const kind of pieces) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return ORDER.flatMap((kind) => {
    const count = counts.get(kind);
    return count === undefined ? [] : [{ kind, count }];
  });
}
