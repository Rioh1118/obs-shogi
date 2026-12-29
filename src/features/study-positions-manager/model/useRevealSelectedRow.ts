import { useLayoutEffect, useRef } from "react";

const EDGE_RATIO = 0.15;
const REST_RATIO = 0.25;

type Extent = { top: number; height: number };

function scrollTopToReveal(row: Extent, view: Extent): number | null {
  if (row.top < view.top + view.height * EDGE_RATIO) {
    return Math.max(0, row.top - view.height * REST_RATIO);
  }
  const rowBottom = row.top + row.height;
  if (rowBottom > view.top + view.height * (1 - EDGE_RATIO)) {
    return rowBottom - view.height * (1 - REST_RATIO);
  }
  return null;
}

/**
 * `selectedIndex` が変わった時点で、選択した行が一覧の端に近い場合に、行が端から離れる位置までスクロールする。
 *
 * 返した `ref` は、スクロールする `listbox` に設定する。
 */
export function useRevealSelectedRow(selectedIndex: number) {
  const listRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (!list || !row) return;

    const top = scrollTopToReveal(
      { top: row.offsetTop, height: row.offsetHeight },
      { top: list.scrollTop, height: list.clientHeight },
    );
    if (top === null) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    list.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
  }, [selectedIndex]);

  return listRef;
}
