import { isAppendOnlyContinuation } from "@/shared/lib/appendOnly";

import type { PositionHit } from "@/shared/api/wire.gen";
import type { RequestId } from "@/entities/search/api/ids";

type HitsCacheEntry = {
  lastChunk: PositionHit[] | null;
  consumed: number;
  flat: PositionHit[];
  snapshot: PositionHit[];
};

export type HitsCache = Map<RequestId, HitsCacheEntry>;

export function flattenHits(
  cache: HitsCache,
  requestId: RequestId,
  chunks: PositionHit[][],
): PositionHit[] {
  const entry = cache.get(requestId);

  const canAppend = !!entry && isAppendOnlyContinuation(chunks, entry.consumed, entry.lastChunk);

  if (canAppend && entry.consumed === chunks.length) return entry.snapshot;

  const flat = canAppend ? entry.flat : [];
  const start = canAppend ? entry.consumed : 0;
  for (let i = start; i < chunks.length; i++) {
    const chunk = chunks[i];
    for (let j = 0; j < chunk.length; j++) flat.push(chunk[j]);
  }

  const snapshot = flat.slice();

  cache.set(requestId, {
    lastChunk: chunks[chunks.length - 1],
    consumed: chunks.length,
    flat,
    snapshot,
  });
  return snapshot;
}
