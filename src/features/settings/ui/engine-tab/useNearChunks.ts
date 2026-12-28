import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** 1つのまとまりとして描画する行の数 */
export const ROWS_PER_CHUNK = 25;

const ESTIMATED_ROW_PX = 40;

/**
 * スクロールする一覧のうち、表示範囲の近くにある行のまとまりを返す。離れたまとまりは、呼び出し側が同じ高さの空の要素に置き換える。
 *
 * `markerRef(index)` は、まとまりの直前に配置する要素の `ref` である。最後のまとまりの後にも1つ配置する。`heightOf` は、測定した高さを返して、測定していない場合は推定した高さ（px）を返す。
 *
 * @param rowCounts まとまりごとの行の数
 */
export function useNearChunks(rowCounts: readonly number[]) {
  const markers = useRef(new Map<number, HTMLElement>());
  const measured = useRef(new Map<number, { height: number; rows: number }>());
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set([0]));
  const refs = useRef(new Map<number, (el: HTMLElement | null) => void>());
  const rowCountsRef = useRef(rowCounts);
  useLayoutEffect(() => {
    rowCountsRef.current = rowCounts;
  });
  const chunkCount = rowCounts.length;

  const update = useCallback(() => {
    const counts = rowCountsRef.current;
    const first = markers.current.get(0);
    if (!first) return;
    const view = visibleRect(first);
    const reach = view.bottom - view.top;
    const top = view.top - reach;
    const bottom = view.bottom + reach;

    const next = new Set<number>();
    for (let index = 0; index < counts.length; index++) {
      const head = markers.current.get(index)?.getBoundingClientRect();
      const tail = markers.current.get(index + 1)?.getBoundingClientRect();
      if (!head || !tail) continue;
      if (head.height === 0) {
        measured.current.set(index, { height: tail.top - head.top, rows: counts[index] ?? 0 });
      }
      if (tail.top >= top && head.top <= bottom) next.add(index);
    }
    setNear((current) => (sameSet(current, next) ? current : next));
  }, []);

  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    // 要素の `scroll` イベントはバブリングしないので、キャプチャの段階で受信する。
    // https://developer.mozilla.org/docs/Web/API/Element/scroll_event
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    };
  }, [chunkCount, update]);

  const markerRef = useCallback((index: number) => {
    let ref = refs.current.get(index);
    if (!ref) {
      ref = (el: HTMLElement | null) => {
        if (el) markers.current.set(index, el);
        else markers.current.delete(index);
      };
      refs.current.set(index, ref);
    }
    return ref;
  }, []);

  const heightOf = useCallback((index: number, rows: number) => {
    const known = measured.current.get(index);
    if (known && known.rows === rows) return known.height;
    let height = 0;
    let counted = 0;
    for (const m of measured.current.values()) {
      height += m.height;
      counted += m.rows;
    }
    return rows * (counted > 0 ? height / counted : ESTIMATED_ROW_PX);
  }, []);

  return { near, markerRef, heightOf };
}

function visibleRect(el: HTMLElement): { top: number; bottom: number } {
  let top = 0;
  let bottom = window.innerHeight;
  for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
    if (getComputedStyle(at).overflowY === "visible") continue;
    const rect = at.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  return { top, bottom: Math.max(top, bottom) };
}

function sameSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}
