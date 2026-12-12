import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** 一覧を何行ずつの固まりに分けて、描くかどうかを決めるか */
export const ROWS_PER_CHUNK = 25;

/** まだ一度も描いていない行の高さの見積もり（px） */
const ESTIMATED_ROW_PX = 40;

/**
 * 一覧の固まりのうち、見えている範囲とその上下に見えている高さ1つぶんの範囲に掛かるものを返す。
 *
 * 固まりの位置は、各固まりの頭と一覧の末尾に置く区切りの要素（`markerRef`）で測る。描く固まりの
 * 区切りは高さ0、描かない固まりの区切りは、最後に描いたときの高さ（無ければ見積もり）の空の箱にする
 * （`heightOf`）。行を区切りと同じ親に並べるのは、選び直して並びが変わっても、行を作り直さずに
 * フォーカスを保つため。
 *
 * 一覧を送る箱は1つに決まらない（エンジンのフォルダの節を開いている間はタブが送る）ので、
 * 祖先のうち中身を切り取る要素を全部たどって、見えている範囲を求める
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
    // 要素の scroll イベントは親へ伝わらないので、捕捉の段階で受ける
    // （https://developer.mozilla.org/docs/Web/API/Element/scroll_event）
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    };
  }, [chunkCount, update]);

  /** 固まり `index` の頭に置く区切りの ref。`index` が固まりの数なら一覧の末尾の区切り。同じ `index` には同じ関数を返す */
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

  /** 描かない固まりの区切りの高さ（px） */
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
