import { useEffect, useEffectEvent } from "react";

/**
 * マウントしている間、`inside` の要素の外側の押下を通知する。押した要素が伝播を停止しても通知する。
 *
 * @param inside 押しても通知しない要素を返す関数。押した時点で呼び出す
 */
export function usePressOutside(
  inside: () => readonly (Element | null)[],
  onPressOutside: () => void,
): void {
  const onPointerDown = useEffectEvent((e: PointerEvent) => {
    const path = e.composedPath();
    if (inside().some((el) => el !== null && path.includes(el))) return;
    onPressOutside();
  });

  useEffect(() => {
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, []);
}
