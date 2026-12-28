import type { Dispatch } from "react";

import type { SearchChunkPayload } from "@/entities/search/api/events";
import type { FilePathEntry, PositionHit, RequestId } from "@/entities/search/api/ids";
import type { Action } from "@/entities/search/model/types";

const CHUNK_FLUSH_MS = 50;

type PendingChunks = { chunks: PositionHit[][]; files: FilePathEntry[] };

export type ChunkBuffer = {
  enqueue: (p: SearchChunkPayload) => void;
  flush: () => void;
  stopAccepting: (requestId?: RequestId) => void;
  noteRequest: (requestId: RequestId) => void;
  generation: () => number;
  isAccepting: (requestId: RequestId) => boolean;
  activate: () => void;
  deactivate: () => void;
};

export function createChunkBuffer(dispatch: Dispatch<Action>): ChunkBuffer {
  const pending = new Map<RequestId, PendingChunks>();
  const droppedRids = new Set<RequestId>();

  let timer: number | null = null;
  let active = true;
  let firstLiveRid: RequestId = 1;
  let maxSeenRid: RequestId = 0;
  let generation = 0;

  const cancelTimer = () => {
    if (timer == null) return;
    window.clearTimeout(timer);
    timer = null;
  };

  const flush = () => {
    cancelTimer();
    if (pending.size === 0) return;

    const batches = [...pending];
    pending.clear();

    for (const [requestId, { chunks, files }] of batches) {
      dispatch({ type: "search_chunks", payload: { requestId, chunks, files } });
    }
  };

  const noteRequest = (requestId: RequestId) => {
    if (requestId > maxSeenRid) maxSeenRid = requestId;
  };

  const isAccepting = (requestId: RequestId) =>
    active && requestId >= firstLiveRid && !droppedRids.has(requestId);

  return {
    flush,
    noteRequest,
    isAccepting,
    generation: () => generation,

    enqueue: (p) => {
      noteRequest(p.requestId);
      if (!isAccepting(p.requestId)) return;

      const cur = pending.get(p.requestId);
      if (cur) {
        cur.chunks.push(p.chunk);
        for (const f of p.files) cur.files.push(f);
      } else {
        pending.set(p.requestId, { chunks: [p.chunk], files: [...p.files] });
      }

      if (timer == null) timer = window.setTimeout(flush, CHUNK_FLUSH_MS);
    },

    stopAccepting: (requestId) => {
      if (requestId == null) {
        pending.clear();
        generation += 1;
        firstLiveRid = maxSeenRid + 1;
        droppedRids.clear();
      } else {
        pending.delete(requestId);
        if (requestId >= firstLiveRid) droppedRids.add(requestId);
      }

      if (pending.size === 0) cancelTimer();
    },

    activate: () => {
      active = true;
    },

    deactivate: () => {
      cancelTimer();
      pending.clear();
      active = false;
    },
  };
}
