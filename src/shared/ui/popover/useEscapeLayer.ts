import { useEffect, useEffectEvent } from "react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { useOverlayLayer } from "@/shared/lib/overlayStack";

/**
 * マウントしている間、前面に表示する要素として登録して、Escape を通知する。
 *
 * Escape は、最も前面の要素だけが受け取る。日本語入力の変換中のキー、修飾キーを付けたキー、他のハンドラが
 * `preventDefault` を呼び出したキーでは、通知しない。
 */
export function useEscapeLayer(onEscape: () => void): void {
  const isTop = useOverlayLayer(true);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
    if (!isUnmodified(e) || !isTop()) return;
    e.preventDefault();
    onEscape();
  });

  useEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
