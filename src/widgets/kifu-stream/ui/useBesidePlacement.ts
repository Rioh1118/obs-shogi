import { useLayoutEffect, useRef, useState } from "react";
import { placeBeside, type BesidePlacement } from "@/shared/lib/popoverPlacement";

export function useBesidePlacement(open: boolean, anchorRect: DOMRect | null) {
  const selfRef = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<BesidePlacement | null>(null);

  const updatePlacement = () => {
    if (!anchorRect) return;
    const pop = selfRef.current;
    if (!pop) return;

    setPlacement(
      placeBeside(
        anchorRect,
        { width: pop.offsetWidth, height: pop.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  };

  useLayoutEffect(() => {
    if (!open || !anchorRect) return;
    requestAnimationFrame(updatePlacement);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `updatePlacement` はレンダーのたびに変わる。依存に含めると、位置の設定とレンダーを繰り返す
  }, [open, anchorRect?.top, anchorRect?.left, anchorRect?.width, anchorRect?.height]);

  useLayoutEffect(() => {
    if (!open) return;
    const onResize = () => updatePlacement();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `updatePlacement` を依存に含めると、レンダーのたびにリスナーを登録し直す
  }, [open]);

  return { selfRef, placement };
}
