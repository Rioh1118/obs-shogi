import { useCallback, useEffect, useRef } from "react";

const POINTED = "data-pointed";

/**
 * ポインタを移動して重ねた行に、`data-pointed` 属性を設定する。
 *
 * 属性は、ポインタが行の外に移動した場合、`positionKey` が変わった場合、返した関数を実行した場合に解除する。
 */
export function usePointedRow(positionKey: string): () => void {
  const pointedRef = useRef<HTMLElement | null>(null);

  const point = useCallback((row: HTMLElement | null) => {
    if (pointedRef.current === row) return;
    pointedRef.current?.removeAttribute(POINTED);
    row?.setAttribute(POINTED, "");
    pointedRef.current = row;
  }, []);

  useEffect(() => {
    let at = { x: NaN, y: NaN };

    const handlePointerMove = (e: PointerEvent) => {
      // WebKit は、停止しているポインタの下の表示が変わった場合も `pointermove` を送信する
      if (e.clientX === at.x && e.clientY === at.y) return;
      at = { x: e.clientX, y: e.clientY };

      point(e.target instanceof Element ? e.target.closest<HTMLElement>(".kifu-row") : null);
    };

    window.addEventListener("pointermove", handlePointerMove, true);
    return () => window.removeEventListener("pointermove", handlePointerMove, true);
  }, [point]);

  const clear = useCallback(() => point(null), [point]);

  useEffect(clear, [clear, positionKey]);

  return clear;
}
