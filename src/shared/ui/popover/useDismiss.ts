import { useEffect, useEffectEvent } from "react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { useOverlayLayer } from "@/shared/lib/overlayStack";

type Dismiss = {
  onEscape: () => void;
  onPressOutside: () => void;
  /** 押しても `onPressOutside` を実行しない要素。押した時点で呼び出す。 */
  inside: () => readonly (Element | null)[];
};

/**
 * マウントしている間、前面に表示する要素として登録して、閉じる操作を通知する。
 *
 * Escape は、最も前面の要素だけが受け取る。日本語入力の変換中のキー、修飾キーを付けたキー、他のハンドラが
 * `preventDefault` を呼び出したキーでは、通知しない。
 */
export function useDismiss({ onEscape, onPressOutside, inside }: Dismiss): void {
  const isTop = useOverlayLayer(true);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
    if (!isUnmodified(e) || !isTop()) return;
    e.preventDefault();
    onEscape();
  });

  const onPointerDown = useEffectEvent((e: PointerEvent) => {
    const path = e.composedPath();
    if (inside().some((el) => el !== null && path.includes(el))) return;
    onPressOutside();
  });

  useEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);
}
