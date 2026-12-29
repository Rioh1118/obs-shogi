import { useEffect, useEffectEvent } from "react";
import { useEscapeLayer } from "@/shared/ui/popover/useEscapeLayer";

type Dismiss = {
  onEscape: () => void;
  onPressOutside: () => void;
  /** 押しても `onPressOutside` を実行しない要素。押した時点で呼び出す。 */
  inside: () => readonly (Element | null)[];
};

/**
 * マウントしている間、閉じる操作（Escape と、外側の押下）を通知する。Escape の条件は `useEscapeLayer` と同じである。
 *
 * 押下は、押した要素が伝播を停止しても通知する。別の場所に描画した子のメニューは、`inside` に加える。
 */
export function useDismiss({ onEscape, onPressOutside, inside }: Dismiss): void {
  useEscapeLayer(onEscape);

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
