import { useLayoutEffect, useState } from "react";
import { computeAnchoredPos, type AnchoredPos } from "@/shared/ui/floating-note/floatingGeometry";
import { subscribePublishedHeights } from "@/shared/ui/notification/usePublishedHeight";

/** `anchorEl` に合わせた位置を返す。ウィンドウの大きさの変更、スクロール、通知のバーの高さの変更に追従する。測るまでは `null` を返す。 */
export function useAnchoredPos(anchorEl: HTMLElement, width: number): AnchoredPos | null {
  const [pos, setPos] = useState<AnchoredPos | null>(null);

  useLayoutEffect(() => {
    const update = () => setPos(computeAnchoredPos(anchorEl, width));
    update();

    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const unsubscribe = subscribePublishedHeights(update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      unsubscribe();
    };
  }, [anchorEl, width]);

  return pos;
}
