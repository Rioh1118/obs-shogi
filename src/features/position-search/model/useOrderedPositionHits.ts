import { useRef } from "react";

import type { PositionHit } from "@/entities/search";
import { isAppendOnlyContinuation } from "@/shared/lib/appendOnly";

type OrderCache = {
  currentAbs: string | null;
  consumed: number;
  lastHit: PositionHit | null;
  same: PositionHit[];
  other: PositionHit[];
  ordered: PositionHit[];
};

/**
 * `currentAbs` の棋譜のヒットを先頭にまとめて返す。残りは `hits` の順序である。
 *
 * `hits` と `currentAbs` が変わらない間は、同じ配列を返す。呼び出し側は、返した配列を変更しない。
 */
export function useOrderedPositionHits(
  hits: PositionHit[],
  resolveAbsPath: (hit: PositionHit) => string | null,
  currentAbs: string | null,
): PositionHit[] {
  const cacheRef = useRef<OrderCache>({
    currentAbs: null,
    consumed: 0,
    lastHit: null,
    same: [],
    other: [],
    ordered: [],
  });

  if (!currentAbs) return hits;

  const cache = cacheRef.current;

  const canAppend =
    cache.currentAbs === currentAbs &&
    isAppendOnlyContinuation(hits, cache.consumed, cache.lastHit);

  if (canAppend && cache.consumed === hits.length) return cache.ordered;

  if (!canAppend) {
    cache.currentAbs = currentAbs;
    cache.consumed = 0;
    cache.same = [];
    cache.other = [];
  }

  for (let i = cache.consumed; i < hits.length; i++) {
    const hit = hits[i];
    const abs = resolveAbsPath(hit);
    if (abs && abs === currentAbs) cache.same.push(hit);
    else cache.other.push(hit);
  }

  cache.consumed = hits.length;
  cache.lastHit = hits[hits.length - 1] ?? null;
  cache.ordered = cache.same.concat(cache.other);

  return cache.ordered;
}
