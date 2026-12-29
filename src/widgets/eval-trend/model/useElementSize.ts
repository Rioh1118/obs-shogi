import { useLayoutEffect, useState, type RefObject } from "react";

type Size = { width: number; height: number };

/** 要素の内側の大きさ（px）を返す。大きさが変わるたびに更新する。測定するまでは `null` を返す。 */
export function useElementSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}
