import {
  useEffectEvent,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  placeDropDown,
  unclampedHeightOf,
  verticalBoundsOfFixedAncestor,
  type DropDownPlacement,
} from "@/shared/lib/popoverPlacement";

const isSame = (a: DropDownPlacement | null, b: DropDownPlacement) =>
  a !== null && a.top === b.top && a.left === b.left && a.maxHeight === b.maxHeight;

/**
 * 入力欄の下（入らない場合は、上と下のうち広い方）に開く、`position: fixed` の一覧の位置と高さの上限を、`style` で返す。
 *
 * 大きさを測るまでは、非表示にして、`isPlaced` に偽を返す。高さの上限がなく、一覧の中をスクロールできないためである。
 *
 * マウントしている間、入力欄のスクロールに合わせて位置を変えて、一覧の外のホイールを無効にする。
 *
 * @param onViewportResize ウィンドウの大きさが変わった場合に呼び出す
 */
export function useDropDownPlacement(
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  onViewportResize: () => void,
): { style: CSSProperties; isPlaced: boolean } {
  const [placement, setPlacement] = useState<DropDownPlacement | null>(null);

  const place = () => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const next = placeDropDown(
      anchor.getBoundingClientRect(),
      { width: menu.offsetWidth, height: unclampedHeightOf(menu) },
      { width: window.innerWidth, height: window.innerHeight },
      verticalBoundsOfFixedAncestor(anchor),
    );
    setPlacement((prev) => (isSame(prev, next) ? prev : next));
  };

  useLayoutEffect(place);

  const isInMenu = (event: Event) => menuRef.current?.contains(event.target as Node) ?? false;
  const onResize = useEffectEvent(onViewportResize);
  const onScroll = useEffectEvent((event: Event) => {
    if (!isInMenu(event)) place();
  });
  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (!isInMenu(event)) event.preventDefault();
  });

  useLayoutEffect(() => {
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, []);

  return {
    style: placement ?? { top: 0, left: 0, visibility: "hidden" },
    isPlaced: placement !== null,
  };
}
