// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type { PositionHit, RequestId } from "@/entities/search/api/ids";
import type { SearchChunkPayload, SearchEndPayload } from "@/entities/search/api/events";
import type { SearchEventHandlers } from "@/entities/search/api/tauri";

let handlers!: SearchEventHandlers;
let listenCount = 0;

let nextRequestId = 0;
let searchPositionImpl: () => Promise<{ requestId: number }> = () =>
  Promise.resolve({ requestId: nextRequestId });

vi.mock("@/entities/search/api/tauri", () => ({
  openProject: vi.fn().mockResolvedValue({ indexedCount: 0 }),
  listenSearchEvents: (h: SearchEventHandlers) => {
    handlers = h;
    listenCount += 1;
    return Promise.resolve(() => {});
  },
  searchPosition: () => searchPositionImpl(),
  cancelSearch: () => Promise.resolve(),
}));

const { PositionSearchProvider } = await import("@/entities/search/model/provider");
const { usePositionSearch } = await import("@/entities/search/model/usePositionSearch");

const RID: RequestId = 7;

function hitAt(fileId: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: fileId }, cursor: { tesuu: 1, forkPointers: [] } };
}

let renders = 0;
let hitCount = 0;
let lastHits: PositionHit[] = [];
let getHits: (rid: number) => PositionHit[] = () => [];
let sessionIds: number[] = [];
let clearSearch: (rid: number) => void = () => {};
let isSearchingRequest: (rid: number) => boolean = () => false;
let searchPosition: (sfen: string) => Promise<unknown> = async () => undefined;

function Probe() {
  const {
    getHitsByRequestId,
    state,
    clearSearch: clear,
    searchPosition: search,
    isSearchingRequest: isSearching,
  } = usePositionSearch();
  renders += 1;
  getHits = getHitsByRequestId;
  clearSearch = clear;
  isSearchingRequest = isSearching;
  searchPosition = (sfen) => search({ sfen, consistency: "BestEffort", chunkSize: 300 });
  sessionIds = Object.keys(state.sessions).map(Number);
  lastHits = getHitsByRequestId(RID);
  hitCount = lastHits.length;
  return null;
}

const hitsOf = (rid: number) => getHits(rid).length;

let elementReads = 0;

function counting(hits: PositionHit[]): PositionHit[] {
  return new Proxy(hits, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) elementReads += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
}

function chunkOf(n: number, from: number): SearchChunkPayload {
  const chunk = Array.from({ length: n }, (_, i) => hitAt(from + i));
  return {
    requestId: RID,
    chunk: counting(chunk),
    files: chunk.map((h) => ({ fileId: h.occ.fileId, absPath: `/root/${h.occ.fileId}.kif` })),
  };
}

let view!: ReturnType<typeof render>;

async function mount() {
  await act(async () => {
    view = render(
      <PositionSearchProvider rootDir={null}>
        <Probe />
      </PositionSearchProvider>,
    );
  });
  renders = 0;
}

function deliver(k: number) {
  for (let i = 0; i < k; i++) {
    act(() => {
      handlers.onSearchChunk(chunkOf(2, i * 2));
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  listenCount = 0;
  renders = 0;
  hitCount = 0;
  elementReads = 0;
  nextRequestId = 0;
  searchPositionImpl = () => Promise.resolve({ requestId: nextRequestId });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("チャンクの合流", () => {
  test("10本届いても、state へ入るのは1回だけ", async () => {
    await mount();

    deliver(10);
    expect(renders).toBe(0);

    act(() => {
      vi.runAllTimers();
    });

    expect(hitCount).toBe(20);
    expect(renders).toBe(1);
  });

  test("溜めた順のまま入る", async () => {
    await mount();

    deliver(3);
    act(() => {
      vi.runAllTimers();
    });

    expect(lastHits.map((h) => h.occ.fileId)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test("検索の終わりは、溜めたぶんを吐き出してから立つ", async () => {
    await mount();

    deliver(4);

    act(() => {
      handlers.onSearchEnd({ requestId: RID } satisfies SearchEndPayload);
    });

    expect(hitCount).toBe(8);

    const rendersAfterEnd = renders;
    act(() => {
      vi.runAllTimers();
    });
    expect(renders).toBe(rendersAfterEnd);
    expect(hitCount).toBe(8);
  });

  test("溜め時間を跨いで届いても、平坦化は末尾だけ足す", async () => {
    await mount();

    for (let i = 0; i < 10; i++) {
      act(() => {
        handlers.onSearchChunk(chunkOf(2, i * 2));
      });
      act(() => {
        vi.runAllTimers();
      });
    }

    expect(hitCount).toBe(20);
    expect(elementReads).toBeLessThanOrEqual(25);
  });

  test("増えたら別の配列として渡す", async () => {
    await mount();

    act(() => {
      handlers.onSearchChunk(chunkOf(2, 0));
    });
    act(() => {
      vi.runAllTimers();
    });
    const first = lastHits;

    act(() => {
      handlers.onSearchChunk(chunkOf(2, 2));
    });
    act(() => {
      vi.runAllTimers();
    });

    expect(lastHits).not.toBe(first);
    expect(first.length).toBe(2);
    expect(lastHits.length).toBe(4);
  });

  test("unmount されたら溜め場ごと捨てる", async () => {
    await act(async () => {
      render(
        <PositionSearchProvider rootDir={null}>
          <Probe />
        </PositionSearchProvider>,
      );
    });

    deliver(3);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    cleanup();

    expect(vi.getTimerCount()).toBe(0);
  });

  test("unmount した後に届いたチャンクは積まない", async () => {
    await act(async () => {
      render(
        <PositionSearchProvider rootDir={null}>
          <Probe />
        </PositionSearchProvider>,
      );
    });

    cleanup();

    act(() => {
      handlers.onSearchChunk(chunkOf(2, 0));
    });

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("購読", () => {
  test("チャンクが届いても描き直されても、購読は1回だけ", async () => {
    await mount();
    expect(listenCount).toBe(1);

    deliver(5);
    act(() => {
      vi.runAllTimers();
    });

    await act(async () => {
      view.rerender(
        <PositionSearchProvider rootDir={null}>
          <Probe />
        </PositionSearchProvider>,
      );
    });

    expect(listenCount).toBe(1);
  });
});

describe("検索の終わり", () => {
  test("始まりを取りこぼしても、終わりは届く", async () => {
    await mount();

    nextRequestId = 3;
    await act(async () => {
      await searchPosition("dummy");
    });
    expect(isSearchingRequest(3)).toBe(true);

    act(() => {
      handlers.onSearchEnd({ requestId: 3 } satisfies SearchEndPayload);
    });

    expect(isSearchingRequest(3)).toBe(false);
  });
});

describe("消えたセッション宛のチャンク", () => {
  test("ルートを開き直した後に届いた、前の検索のチャンクは捨てる", async () => {
    await mount();

    act(() => {
      handlers.onSearchBegin({ requestId: RID, stale: false });
      handlers.onSearchChunk(chunkOf(2, 0));
    });

    await act(async () => {
      view.rerender(
        <PositionSearchProvider rootDir="/ws">
          <Probe />
        </PositionSearchProvider>,
      );
    });

    act(() => {
      handlers.onSearchChunk(chunkOf(2, 2));
    });
    act(() => {
      vi.runAllTimers();
    });

    expect(hitCount).toBe(0);
  });

  test("捨てた検索の終わりが届いても、セッションは戻らない", async () => {
    await mount();

    act(() => {
      handlers.onSearchBegin({ requestId: RID, stale: false });
      handlers.onSearchChunk(chunkOf(2, 0));
    });
    act(() => {
      vi.runAllTimers();
    });
    expect(sessionIds).toEqual([RID]);

    act(() => {
      clearSearch(RID);
    });
    expect(sessionIds).toEqual([]);

    act(() => {
      handlers.onSearchEnd({ requestId: RID } satisfies SearchEndPayload);
    });

    expect(sessionIds).toEqual([]);
  });

  test("捨てた検索の始まりが届いても、セッションは戻らない", async () => {
    await mount();

    act(() => {
      handlers.onSearchBegin({ requestId: RID, stale: false });
      handlers.onSearchChunk(chunkOf(2, 0));
    });
    act(() => {
      vi.runAllTimers();
    });

    act(() => {
      clearSearch(RID);
    });

    act(() => {
      handlers.onSearchBegin({ requestId: RID, stale: false });
    });

    expect(sessionIds).toEqual([]);
  });

  test("イベントを1つも見ていない検索でも、捨てたら線より後ろに残らない", async () => {
    await mount();

    act(() => {
      handlers.onSearchBegin({ requestId: 8, stale: false });
    });

    nextRequestId = 9;
    await act(async () => {
      await searchPosition("dummy");
    });
    act(() => {
      clearSearch(9);
    });

    await act(async () => {
      view.rerender(
        <PositionSearchProvider rootDir="/ws">
          <Probe />
        </PositionSearchProvider>,
      );
    });

    act(() => {
      handlers.onSearchChunk({ ...chunkOf(2, 0), requestId: 9 });
    });
    act(() => {
      vi.runAllTimers();
    });

    expect(hitsOf(9)).toBe(0);
  });

  test("番号が返る前にルートを開き直された検索は、state に残らない", async () => {
    await mount();

    let settle!: (out: { requestId: number }) => void;
    searchPositionImpl = () => new Promise((resolve) => (settle = resolve));
    let launched!: Promise<unknown>;
    act(() => {
      launched = searchPosition("dummy");
    });

    await act(async () => {
      view.rerender(
        <PositionSearchProvider rootDir="/ws">
          <Probe />
        </PositionSearchProvider>,
      );
    });

    await act(async () => {
      settle({ requestId: 12 });
      await launched;
    });

    act(() => {
      handlers.onSearchChunk({ ...chunkOf(2, 0), requestId: 12 });
    });
    act(() => {
      vi.runAllTimers();
    });

    expect(sessionIds).toEqual([]);
    expect(hitsOf(12)).toBe(0);
  });

  test("開き直した後に始まった検索は通る", async () => {
    await mount();

    act(() => {
      handlers.onSearchBegin({ requestId: RID, stale: false });
      handlers.onSearchChunk(chunkOf(2, 0));
    });

    await act(async () => {
      view.rerender(
        <PositionSearchProvider rootDir="/ws">
          <Probe />
        </PositionSearchProvider>,
      );
    });

    const nextRid = RID + 1;
    act(() => {
      handlers.onSearchBegin({ requestId: nextRid, stale: false });
      handlers.onSearchChunk({ ...chunkOf(2, 0), requestId: nextRid });
    });
    act(() => {
      vi.runAllTimers();
    });

    expect(hitsOf(nextRid)).toBe(2);
  });
});
