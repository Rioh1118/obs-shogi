// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { RequestId } from "@/entities/search/api/ids";
import type { Action } from "@/entities/search/model/reducer";
import { createSearchInbox } from "@/entities/search/model/searchInbox";
import type { PositionHit, SearchChunkPayload } from "@/shared/api/wire.gen";

const FLUSH_MS = 50;

function hitAt(fileId: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: fileId }, cursor: { tesuu: 1, forkPointers: [] } };
}

function chunkOf(requestId: RequestId): SearchChunkPayload {
  return { requestId, chunk: [hitAt(requestId)], files: [] };
}

function setup() {
  const dispatched: Action[] = [];
  const inbox = createSearchInbox((a) => dispatched.push(a));
  inbox.start();
  const begin = (requestId: RequestId) => inbox.handlers.onSearchBegin({ requestId, stale: false });
  return { dispatched, inbox, begin, receive: inbox.handlers.onSearchChunk };
}

const hitsOf = (dispatched: Action[]) =>
  dispatched.flatMap((a) => (a.type === "search_hits" ? [a.payload.requestId] : []));

const begunOf = (dispatched: Action[]) =>
  dispatched.flatMap((a) => (a.type === "search_begin" ? [a.payload.requestId] : []));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ヒットをまとめる", () => {
  test("溜めてから、待ち時間ぶん経ったところで1回だけ吐き出す", () => {
    const { dispatched, receive } = setup();

    receive(chunkOf(1));
    receive(chunkOf(1));
    expect(dispatched).toHaveLength(0);

    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched).toEqual([
      { type: "search_hits", payload: { requestId: 1, hits: [hitAt(1), hitAt(1)], files: [] } },
    ]);
  });

  test("検索が終わったら、待ち時間を待たずに吐き出してから終わりを渡す", () => {
    const { dispatched, inbox, receive } = setup();

    receive(chunkOf(1));
    inbox.handlers.onSearchEnd({ requestId: 1 });

    expect(dispatched.map((a) => a.type)).toEqual(["search_hits", "search_end"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("待ち時間の中で続けて届いたファイルも全部渡す", () => {
    const { dispatched, receive } = setup();
    const entry = (fileId: number) => ({ fileId, absPath: `/ws/${fileId}.kif` });

    receive({ requestId: 1, chunk: [], files: [entry(1)] });
    receive({ requestId: 1, chunk: [], files: [entry(2)] });
    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toMatchObject({ payload: { files: [entry(1), entry(2)] } });
  });

  test("溜めた分を全部捨てたらタイマも止める", () => {
    const { inbox, receive } = setup();

    receive(chunkOf(1));
    receive(chunkOf(2));
    inbox.drop(1);
    expect(vi.getTimerCount()).toBe(1);

    inbox.drop(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("破棄した検索", () => {
  test("捨てた番号は通さない", () => {
    const { dispatched, inbox, begin, receive } = setup();

    receive(chunkOf(5));
    inbox.drop(5);
    begin(5);
    receive(chunkOf(5));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched).toEqual([{ type: "clear_search", payload: { requestId: 5 } }]);
  });

  test("いま在るものを全部止めると、その時点までの番号は1つも通らない", () => {
    const { dispatched, inbox, begin, receive } = setup();

    begin(8);
    receive(chunkOf(8));
    inbox.dropAll();

    begin(7);
    begin(8);
    receive(chunkOf(8));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(begunOf(dispatched)).toEqual([8]);
    expect(hitsOf(dispatched)).toEqual([]);

    begin(9);
    receive(chunkOf(9));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(begunOf(dispatched)).toEqual([8, 9]);
    expect(hitsOf(dispatched)).toEqual([9]);
  });

  test("一度も知らせていない番号でも、線が引かれていなければ通る", () => {
    const { dispatched, receive } = setup();

    receive(chunkOf(42));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(hitsOf(dispatched)).toEqual([42]);
  });
});

describe("番号を待っている検索", () => {
  test("待っている間に開き直さなければ、登録する", () => {
    const { dispatched, inbox } = setup();

    expect(inbox.expectRequest()(3)).toBe(true);

    expect(dispatched).toEqual([{ type: "search_requested", payload: { requestId: 3 } }]);
  });

  test("待っている間に開き直したら、登録しないで破棄する", () => {
    const { dispatched, inbox, receive } = setup();

    const admit = inbox.expectRequest();
    inbox.dropAll();
    expect(admit(3)).toBe(false);
    receive(chunkOf(3));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched.map((a) => a.type)).toEqual(["open_start", "clear_search"]);
  });
});

describe("受け取りを止める", () => {
  test("止めたら、以後は積まずタイマも張らない", () => {
    const { dispatched, inbox, begin, receive } = setup();

    inbox.stop();
    begin(1);
    receive(chunkOf(1));

    expect(vi.getTimerCount()).toBe(0);
    expect(dispatched).toHaveLength(0);
  });

  test("止めたあと開け直せば、また積む", () => {
    const { dispatched, inbox, receive } = setup();

    inbox.stop();
    inbox.start();
    receive(chunkOf(1));
    vi.advanceTimersByTime(FLUSH_MS);

    expect(hitsOf(dispatched)).toEqual([1]);
  });

  test("止めると、溜めていたぶんは吐き出さずに消える", () => {
    const { dispatched, inbox, receive } = setup();

    receive(chunkOf(1));
    inbox.stop();
    inbox.start();
    vi.advanceTimersByTime(FLUSH_MS);

    expect(dispatched).toHaveLength(0);
  });
});
