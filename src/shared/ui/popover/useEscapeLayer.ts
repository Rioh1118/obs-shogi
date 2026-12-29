import { useEffect, useEffectEvent } from "react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { useOverlayLayer } from "@/shared/lib/overlayStack";

/**
 * マウントしている間、前面に表示する要素として登録して、Escape を通知する。
 *
 * Escape は、最も前面の要素だけが受け取る。日本語入力の変換中のキー、修飾キーを付けたキー、他のハンドラが
 * `preventDefault` を呼び出したキーでは、通知しない。
 *
 * @param onEscape `null` の場合は、登録だけを行い、Escape を処理しない
 * @returns 最も前面の要素であるかどうかを返す関数
 */
export function useEscapeLayer(onEscape: (() => void) | null): () => boolean {
  const isTop = useOverlayLayer(true);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (onEscape === null || e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
    if (!isUnmodified(e) || !isTop()) return;
    e.preventDefault();
    onEscape();
  });

  useEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return isTop;
}
