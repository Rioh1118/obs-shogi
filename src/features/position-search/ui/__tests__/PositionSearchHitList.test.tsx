// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ComponentProps } from "react";

import type { PositionHit } from "@/entities/search";
import PositionSearchHitList from "@/features/position-search/ui/PositionSearchHitList";

const appConfig = { root_dir: "/root" };

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: appConfig }),
}));

vi.mock("@/entities/game", () => ({
  useLoadedKifuPath: () => "/root/a.kif",
}));

const movesOf = vi.fn((abs: string): string[] => [`${abs} の手`]);
const seenCaches: unknown[] = [];

vi.mock("@/features/position-search/model/useContinuation", () => {
  const mocked = {
    useContinuation: (cache: unknown, _hit: unknown, abs: string) => {
      seenCaches.push(cache);
      return { status: "read" as const, moves: movesOf(abs) };
    },
  };
  return mocked satisfies typeof import("@/features/position-search/model/useContinuation");
});

function hitAt(tesuu: number): PositionHit {
  return {
    fileId: tesuu,
    cursor: { tesuu, forkPointers: [] },
  } as unknown as PositionHit;
}

const HITS = Array.from({ length: 12 }, (_, i) => hitAt(i + 1));

function renderList(hits: PositionHit[], overrides: Partial<ListProps> = {}) {
  return render(
    <PositionSearchHitList
      hits={hits}
      activeIndex={0}
      onActiveIndexChange={() => {}}
      onAccept={() => {}}
      isSearching={false}
      error={null}
      resolveAbsPath={(h) => `/root/${h.cursor.tesuu}.kif`}
      hasQuery
      indexHealth="ok"
      sessionStale={false}
      {...overrides}
    />,
  );
}

type ListProps = ComponentProps<typeof PositionSearchHitList>;

afterEach(() => {
  cleanup();
  seenCaches.length = 0;
  appConfig.root_dir = "/root";
});

describe("PositionSearchHitList", () => {
  test("行の高さを決め打たない（カードがスロットからはみ出せる形を作らない）", () => {
    const { container } = renderList(HITS);

    const rows = [...container.querySelectorAll<HTMLElement>(".pos-hit")];
    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      expect(row.style.height).toBe("");
    }
  });

  test("option が listbox の直接の子で、位置と総数を持つ", () => {
    const { container } = renderList(HITS);

    const listbox = container.querySelector<HTMLElement>('[role="listbox"]');
    expect(listbox).not.toBeNull();

    const options = [...container.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.length).toBeGreaterThan(1);

    for (const option of options) {
      expect(option.parentElement).toBe(listbox);
      expect(option.getAttribute("aria-setsize")).toBe(String(HITS.length));
      expect(option.getAttribute("aria-posinset")).not.toBeNull();
    }
  });

  test("Tab の止まり場は選択している行だけ", () => {
    const { container } = renderList(HITS, { activeIndex: 2 });

    const options = [...container.querySelectorAll<HTMLElement>('[role="option"]')];
    const tabbable = options.filter((o) => o.tabIndex === 0);

    expect(tabbable).toHaveLength(1);
    expect(tabbable[0].getAttribute("aria-selected")).toBe("true");
  });

  test("選択している行が焦点を持つ", () => {
    const { container } = renderList(HITS, { activeIndex: 3 });

    const options = [...container.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(document.activeElement).toBe(options[3]);
    expect(options[3].getAttribute("aria-selected")).toBe("true");
  });

  test("ヒットが無いときはカードを出さず、理由を1つだけ出す", () => {
    const { container } = renderList([], { isSearching: true });
    expect(container.querySelectorAll(".pos-hit")).toHaveLength(0);
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  test("検索中でも、届いたヒットは選べる", () => {
    const onActiveIndexChange = vi.fn();
    const { container } = renderList(HITS, { isSearching: true, onActiveIndexChange });

    const cards = [...container.querySelectorAll<HTMLButtonElement>(".pos-hit")];
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.some((c) => c.disabled)).toBe(false);

    fireEvent.click(cards[1]);
    expect(onActiveIndexChange).toHaveBeenCalledWith(1);
  });

  test("1打目と別の行に落ちた2打目では開かない（車輪で送ってから押した行）", () => {
    const onAccept = vi.fn();
    const onActiveIndexChange = vi.fn();
    const { container } = renderList(HITS, { activeIndex: 0, onAccept, onActiveIndexChange });

    const cards = [...container.querySelectorAll<HTMLButtonElement>(".pos-hit")];
    fireEvent.click(cards[3], { detail: 2 });
    fireEvent.dblClick(cards[3], { detail: 2 });

    expect(onAccept).not.toHaveBeenCalled();
    expect(onActiveIndexChange).toHaveBeenCalledWith(3);
  });

  test("2打とも同じ行なら開く", () => {
    const onAccept = vi.fn();
    const { container } = renderList(HITS, { activeIndex: 3, onAccept });

    const cards = [...container.querySelectorAll<HTMLButtonElement>(".pos-hit")];
    fireEvent.click(cards[3], { detail: 2 });

    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledWith(HITS[3]);
  });

  test("3打目でも、直前の打鍵と同じ行なら開く", () => {
    const onAccept = vi.fn();
    const { container } = renderList(HITS, { activeIndex: 3, onAccept });

    const cards = [...container.querySelectorAll<HTMLButtonElement>(".pos-hit")];
    fireEvent.click(cards[3], { detail: 3 });

    expect(onAccept).toHaveBeenCalledWith(HITS[3]);
  });

  test("1打目では開かない", () => {
    const onAccept = vi.fn();
    const { container } = renderList(HITS, { activeIndex: 3, onAccept });

    const cards = [...container.querySelectorAll<HTMLButtonElement>(".pos-hit")];
    fireEvent.click(cards[3], { detail: 1 });

    expect(onAccept).not.toHaveBeenCalled();
  });

  test("行に、棋譜の名前、フォルダ、手数と変化の数を表示する", () => {
    const forked = {
      ...hitAt(7),
      cursor: { tesuu: 7, forkPointers: [{ te: 3, forkIndex: 0 }] },
    } as unknown as PositionHit;
    const { container } = renderList([forked], {
      resolveAbsPath: () => "/root/戦型/角換わり.kif",
    });

    const row = container.querySelector<HTMLElement>(".pos-hit");
    expect(row?.querySelector(".pos-hit__file")?.textContent).toBe("角換わり.kif");
    expect(row?.querySelector(".pos-hit__place")?.textContent).toBe("戦型");
    expect(row?.querySelector(".pos-hit__meta")?.textContent).toBe("7手目、変化1");
  });

  test("選択している行だけを強調する", () => {
    const { container } = renderList(HITS.slice(0, 3), { activeIndex: 1 });

    const rows = [...container.querySelectorAll(".pos-hit")];
    expect(rows.map((row) => row.className.includes("pos-hit--active"))).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("選択していない行にも、その行の棋譜の続きの指し手を表示する", () => {
    const { container } = renderList(HITS.slice(0, 3), { activeIndex: 1 });

    const rows = [...container.querySelectorAll(".pos-hit")];
    expect(rows.map((row) => row.querySelector(".pos-hit__next")?.textContent)).toEqual([
      "/root/1.kif の手",
      "/root/2.kif の手",
      "/root/3.kif の手",
    ]);
  });

  test("全部の行が、選択が変わった後も、同じキャッシュを使う", () => {
    const list = (activeIndex: number) => (
      <PositionSearchHitList
        hits={HITS.slice(0, 3)}
        activeIndex={activeIndex}
        onActiveIndexChange={() => {}}
        onAccept={() => {}}
        isSearching={false}
        error={null}
        resolveAbsPath={(h) => `/root/${h.cursor.tesuu}.kif`}
        hasQuery
        indexHealth="ok"
        sessionStale={false}
      />
    );
    const { rerender } = render(list(0));
    const readsBeforeMove = seenCaches.length;
    rerender(list(1));

    expect(readsBeforeMove).toBeGreaterThanOrEqual(3);
    expect(seenCaches.length).toBeGreaterThan(readsBeforeMove);
    expect(new Set(seenCaches).size).toBe(1);
  });

  test("続きの指し手がない場合は、ないことを表示する", () => {
    movesOf.mockReturnValueOnce([]);
    const { container } = renderList(HITS.slice(0, 1));

    expect(container.querySelector(".pos-hit__next")?.textContent).toBe("続きの手はありません");
  });

  test("開いている棋譜の行だけに「開いています」を表示する", () => {
    const { container } = renderList(HITS.slice(0, 2), {
      resolveAbsPath: (h) => (h.cursor.tesuu === 1 ? "/root/a.kif" : "/root/b.kif"),
    });

    const places = [...container.querySelectorAll(".pos-hit__place")];
    expect(places.map((place) => place.textContent)).toEqual([
      "開いていますワークスペースの直下",
      "ワークスペースの直下",
    ]);
  });

  test("索引がパスを返さない行は、場所が分からないことを表示する", () => {
    const { container } = renderList(HITS.slice(0, 1), { resolveAbsPath: () => null });

    expect(container.querySelector(".pos-hit__file")?.textContent).toBe("場所が分からない棋譜");
    expect(container.querySelector(".pos-hit__place")).toBeNull();
    expect(container.querySelector(".pos-hit__next")).toBeNull();
  });

  test("ルートが変わったら、行のパスを新しいルートからの相対で出し直す", () => {
    const list = () => (
      <PositionSearchHitList
        hits={HITS.slice(0, 1)}
        activeIndex={0}
        onActiveIndexChange={() => {}}
        onAccept={() => {}}
        isSearching={false}
        error={null}
        resolveAbsPath={() => "/root/戦型/角換わり.kif"}
        hasQuery
        indexHealth="ok"
        sessionStale={false}
      />
    );
    const { container, rerender } = render(list());
    rerender(list());
    expect(container.querySelector(".pos-hit__place")?.textContent).toBe("戦型");

    appConfig.root_dir = "/root/戦型";
    rerender(list());

    expect(container.querySelector(".pos-hit__place")?.textContent).toBe("ワークスペースの直下");
  });
});
