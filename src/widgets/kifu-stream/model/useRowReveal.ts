import { useCallback, useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { kifuRowId } from "@/widgets/kifu-stream/lib/rowId";
import { scrollToRowSafeZone } from "@/widgets/kifu-stream/lib/scrollToRowSafeZone";

const RECENT_SCROLL_MS = 120;

function findRow(list: HTMLElement | null, te: number): HTMLElement | null {
  return list?.querySelector<HTMLElement>(`#${kifuRowId(te)}`) ?? null;
}

/** 1行分の高さ。コメントを表示している行は高いので、最初と最後の行の低い方にする。 */
function rowUnit(list: HTMLElement): number {
  const heights = [list.firstElementChild, list.lastElementChild].map((el) =>
    el instanceof HTMLElement ? el.offsetHeight : 0,
  );
  return Math.max(1, Math.min(...heights));
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

/**
 * 一覧をスクロールして、行を見える位置に表示する。
 *
 * 現在の手の行は、`positionKey` が変わった場合と、一覧の高さが変わって行が外に出た場合に、自動で表示する。
 */
export function useRowReveal(
  listRef: RefObject<HTMLElement | null>,
  currentTesuu: number,
  positionKey: string,
) {
  const lastScrollAtRef = useRef(0);

  const revealRow = useCallback(
    (te: number) => {
      const list = listRef.current;
      const row = findRow(list, te);
      if (!list || !row) return;

      const now = performance.now();
      const isRepeated = now - lastScrollAtRef.current < RECENT_SCROLL_MS;
      lastScrollAtRef.current = now;
      const behavior = isRepeated || prefersReducedMotion() ? "auto" : "smooth";
      scrollToRowSafeZone(list, row, behavior, rowUnit(list));
    },
    [listRef],
  );

  /** 直前のスクロールから `RECENT_SCROLL_MS` が経過していない場合は、スクロールしない。 */
  const revealRowUnlessScrolling = useCallback(
    (te: number) => {
      if (performance.now() - lastScrollAtRef.current >= RECENT_SCROLL_MS) revealRow(te);
    },
    [revealRow],
  );

  /** 行の一部でも一覧の外にある場合だけ、スクロールする。 */
  const revealHiddenRow = useCallback(
    (te: number) => {
      const list = listRef.current;
      const row = findRow(list, te);
      if (!list || !row) return;

      const view = list.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      if (rect.top < view.top || rect.bottom > view.bottom) revealRow(te);
    },
    [listRef, revealRow],
  );

  useEffect(() => {
    revealRow(currentTesuu);
  }, [positionKey, currentTesuu, revealRow]);

  const onHeightChange = useEffectEvent(() => revealHiddenRow(currentTesuu));
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let lastHeight = list.clientHeight;
    const observer = new ResizeObserver(() => {
      if (list.clientHeight === lastHeight) return;
      lastHeight = list.clientHeight;
      onHeightChange();
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [listRef]);

  return { revealRowUnlessScrolling, revealHiddenRow };
}
