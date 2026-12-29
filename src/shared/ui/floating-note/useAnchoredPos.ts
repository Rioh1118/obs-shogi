import { useLayoutEffect, useState } from "react";
import { computeAnchoredPos, type AnchoredPos } from "@/shared/ui/floating-note/floatingGeometry";

/** `anchorEl` に合わせた位置を返す。ウィンドウの大きさの変更とスクロールに追従する。測るまでは `null` を返す。 */
export function useAnchoredPos(anchorEl: HTMLElement, width: number): AnchoredPos | null {
  const [pos, setPos] = useState<AnchoredPos | null>(null);

  useLayoutEffect(() => {
    const update = () => setPos(computeAnchoredPos(anchorEl, width));
    update();

    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchorEl, width]);

  return pos;
}
