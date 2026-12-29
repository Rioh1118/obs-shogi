import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from "react";

type Size = { width: number; height: number };
type Position = { top: number; left: number };

const OFFSCREEN: Position = { top: -9999, left: -9999 };

/**
 * `position: fixed` の要素の位置を返す。大きさを測るまでは、画面の外の位置を返す。
 *
 * レンダーの後、ウィンドウの大きさが変わった場合、スクロールした場合に、`place` で計算し直す。
 */
export function useFixedPlacement(
  ref: RefObject<HTMLElement | null>,
  place: (size: Size, viewport: Size) => Position,
): Position {
  const [position, setPosition] = useState(OFFSCREEN);

  const update = () => {
    const el = ref.current;
    if (!el) return;
    const { top, left } = place(
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    setPosition((prev) => (prev.top === top && prev.left === left ? prev : { top, left }));
  };

  useLayoutEffect(update);

  const onViewportChange = useEffectEvent(update);
  useEffect(() => {
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, []);

  return position;
}
