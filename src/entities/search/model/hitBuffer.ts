import type { RequestId } from "@/entities/search/api/ids";
import type { FilePathEntry, PositionHit, SearchChunkPayload } from "@/shared/api/wire.gen";

const FLUSH_MS = 50;

export type BufferedHits = {
  requestId: RequestId;
  hits: PositionHit[];
  files: FilePathEntry[];
};

/**
 * 届いたヒットを、検索ごとに1つにまとめて `FLUSH_MS` の間隔で渡す。イベントごとに画面を更新しない。
 *
 * - `flush`: 待たないで、まとめたヒットを渡す
 * - `discard`: まとめたヒットを破棄する。番号を省略した場合は、全部の検索のヒットを破棄する
 */
export type HitBuffer = {
  add: (chunk: SearchChunkPayload) => void;
  flush: () => void;
  discard: (requestId?: RequestId) => void;
};

export function createHitBuffer(deliver: (buffered: BufferedHits) => void): HitBuffer {
  const pending = new Map<RequestId, SearchChunkPayload[]>();
  let timer: number | null = null;

  const stopTimer = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  };

  const flush = () => {
    stopTimer();
    const batches = [...pending];
    pending.clear();
    for (const [requestId, chunks] of batches) {
      deliver({
        requestId,
        hits: chunks.flatMap((c) => c.chunk),
        files: chunks.flatMap((c) => c.files),
      });
    }
  };

  return {
    flush,

    add: (chunk) => {
      const chunks = pending.get(chunk.requestId);
      if (chunks) chunks.push(chunk);
      else pending.set(chunk.requestId, [chunk]);
      timer ??= window.setTimeout(flush, FLUSH_MS);
    },

    discard: (requestId) => {
      if (requestId === undefined) pending.clear();
      else pending.delete(requestId);
      if (pending.size === 0) stopTimer();
    },
  };
}
