import { useLayoutEffect, useState, type RefObject } from "react";
import { pvLinesFor } from "@/widgets/analysis-pane/lib/pvLines";

/** 候補手の表を表示する要素の高さから、読み筋の行数を計算する。 */
export function usePvLines(ref: RefObject<HTMLElement | null>, rowCount: number): number {
  const [lines, setLines] = useState(1);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setLines(pvLinesFor(el.getBoundingClientRect().height, rowCount));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, rowCount]);

  return lines;
}
