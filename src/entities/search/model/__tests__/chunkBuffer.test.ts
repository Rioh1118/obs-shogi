// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { PositionHit, RequestId } from "@/entities/search/api/ids";
import type { SearchChunkPayload } from "@/entities/search/api/events";
import type { Action } from "@/entities/search/model/types";
import { createChunkBuffer } from "@/entities/search/model/chunkBuffer";

const FLUSH_MS = 50;

function hitAt(fileId: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: fileId }, cursor: { tesuu: 1, forkPointers: [] } };
}

function chunkOf(requestId: RequestId): SearchChunkPayload {
  return { requestId, chunk: [hitAt(requestId)], files: [] };
}

function setup() {
  const dispatched: Action[] = [];
  const buffer = createChunkBuffer((a) => dispatched.push(a));
  buffer.activate();
  return { dispatched, buffer };
}

const ridsOf = (dispatched: Action[]) =>
  dispatched.flatMap((a) => (a.type === "search_chunks" ? [a.payload.requestId] : []));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createChunkBuffer", () => {
  test("溜めてから、待ち時間ぶん経ったところで1回だけ吐き出す", () => {
    const { dispatched, buffer } = setup();

    buffer.enqueue(chunkOf(1));
    buffer.enqueue(chunkOf(1));
    expect(dispatched).toHaveLength(0);

    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toMatchObject({ type: "search_chunks", payload: { requestId: 1 } });
  });

  test("吐き出しは待ち時間を待たずに呼べる", () => {
    const { dispatched, buffer } = setup();

    buffer.enqueue(chunkOf(1));
    buffer.flush();

    expect(ridsOf(dispatched)).toEqual([1]);
  });

  test("捨てた rid は通さない", () => {
    const { dispatched, buffer } = setup();

    buffer.noteRequest(5);
    buffer.stopAccepting(5);
    buffer.enqueue(chunkOf(5));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(ridsOf(dispatched)).toEqual([]);
    expect(buffer.isAccepting(5)).toBe(false);
  });

  test("いま在るものを全部止めると、その時点までの rid は1つも通らない", () => {
    const { dispatched, buffer } = setup();

    buffer.noteRequest(8);
    buffer.stopAccepting();

    buffer.enqueue(chunkOf(8));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(ridsOf(dispatched)).toEqual([]);
    expect(buffer.isAccepting(8)).toBe(false);

    expect(buffer.isAccepting(9)).toBe(true);
    buffer.enqueue(chunkOf(9));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(ridsOf(dispatched)).toEqual([9]);
  });

  test("一度も知らせていない rid でも、線が引かれていなければ通る", () => {
    const { dispatched, buffer } = setup();

    buffer.enqueue(chunkOf(42));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(ridsOf(dispatched)).toEqual([42]);
  });

  test("止めたら、以後は積まずタイマも張らない", () => {
    const { dispatched, buffer } = setup();

    buffer.deactivate();
    buffer.enqueue(chunkOf(1));

    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(dispatched).toHaveLength(0);
  });

  test("止めたあと開け直せば、また積む", () => {
    const { dispatched, buffer } = setup();

    buffer.deactivate();
    buffer.activate();
    buffer.enqueue(chunkOf(1));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(ridsOf(dispatched)).toEqual([1]);
  });

  test("止めると、溜めていたぶんは吐き出さずに消える", () => {
    const { dispatched, buffer } = setup();

    buffer.enqueue(chunkOf(1));
    buffer.deactivate();
    buffer.activate();
    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched).toHaveLength(0);
  });

  test("待ち時間の中で続けて届いたファイルも全部渡す", () => {
    const { buffer, dispatched } = setup();
    const entry = (fileId: number) => ({ fileId, absPath: `/ws/${fileId}.kif` });

    buffer.enqueue({ requestId: 1, chunk: [], files: [entry(1)] });
    buffer.enqueue({ requestId: 1, chunk: [], files: [entry(2)] });
    buffer.flush();

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toMatchObject({
      type: "search_chunks",
      payload: { files: [entry(1), entry(2)] },
    });
  });

  test("溜めた分を全部捨てたらタイマも止める", () => {
    const { buffer } = setup();

    buffer.enqueue({ requestId: 1, chunk: [], files: [] });
    expect(vi.getTimerCount()).toBe(1);

    buffer.stopAccepting(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
