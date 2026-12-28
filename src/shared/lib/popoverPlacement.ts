type Size = { width: number; height: number };

type AnchorRect = Pick<DOMRect, "top" | "left" | "right" | "bottom" | "height">;

export type BesidePlacement = { top: number; left: number; side: "right" | "left" };

/** ウィンドウの端との間隔（px） */
export const VIEWPORT_MARGIN = 8;
const SIDE_GAP = 8;
const DROP_GAP = 6;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** `anchor` の右に表示する位置を返す。右に入らない場合は左にする。縦の中央を `anchor` に合わせる。 */
export function placeBeside(anchor: AnchorRect, pop: Size, viewport: Size): BesidePlacement {
  let side: BesidePlacement["side"] = "right";
  let left = anchor.right + SIDE_GAP;
  if (left + pop.width + VIEWPORT_MARGIN > viewport.width) {
    side = "left";
    left = anchor.left - pop.width - SIDE_GAP;
  }

  const centeredTop = anchor.top + anchor.height / 2 - pop.height / 2;
  return {
    top: clamp(centeredTop, VIEWPORT_MARGIN, viewport.height - pop.height - VIEWPORT_MARGIN),
    left: clamp(left, VIEWPORT_MARGIN, viewport.width - pop.width - VIEWPORT_MARGIN),
    side,
  };
}

/** 右端を `anchor` に合わせて、下に表示する位置を返す。下に入らない場合は上に、上にも入らない場合は下にする。 */
export function placeBelowOrAbove(
  anchor: AnchorRect,
  menu: Size,
  viewport: Size,
): { top: number; left: number } {
  const left = clamp(
    anchor.right - menu.width,
    VIEWPORT_MARGIN,
    viewport.width - menu.width - VIEWPORT_MARGIN,
  );

  const spaceBelow = viewport.height - anchor.bottom;
  const spaceAbove = anchor.top;

  let top: number;
  if (spaceBelow >= menu.height + VIEWPORT_MARGIN) {
    top = anchor.bottom + DROP_GAP;
  } else if (spaceAbove >= menu.height + VIEWPORT_MARGIN) {
    top = anchor.top - menu.height - DROP_GAP;
  } else {
    top = clamp(
      anchor.bottom + DROP_GAP,
      VIEWPORT_MARGIN,
      viewport.height - menu.height - VIEWPORT_MARGIN,
    );
  }

  return { top, left };
}

export type DropDownPlacement = { top: number; left: number; maxHeight: number };

type VerticalBounds = { top: number; bottom: number };

/**
 * 左端を `anchor` に合わせて、下に表示する位置と、高さの上限を返す。下に入らない場合は、上と下のうち広い方にする。
 *
 * @param menu 高さを制限していない大きさ
 * @param bounds 一覧を表示できる縦の範囲。省略した場合はウィンドウの全体
 */
export function placeDropDown(
  anchor: AnchorRect,
  menu: Size,
  viewport: Size,
  bounds: VerticalBounds = { top: 0, bottom: viewport.height },
): DropDownPlacement {
  const left = clamp(anchor.left, VIEWPORT_MARGIN, viewport.width - menu.width - VIEWPORT_MARGIN);

  const top = anchor.bottom + DROP_GAP;
  const roomBelow = Math.max(0, bounds.bottom - VIEWPORT_MARGIN - top);
  const bottom = anchor.top - DROP_GAP;
  const roomAbove = Math.max(0, bottom - (bounds.top + VIEWPORT_MARGIN));

  if (menu.height <= roomBelow || roomBelow >= roomAbove) {
    return { top, left, maxHeight: roomBelow };
  }
  return { top: bottom - Math.min(menu.height, roomAbove), left, maxHeight: roomAbove };
}

/** 最も近い `position: fixed` の祖先の、上端と下端を返す。祖先がない場合は、ウィンドウの上端と下端を返す。 */
export function verticalBoundsOfFixedAncestor(button: HTMLElement): {
  top: number;
  bottom: number;
} {
  for (let el = button.parentElement; el; el = el.parentElement) {
    if (getComputedStyle(el).position !== "fixed") continue;
    const rect = el.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  }
  return { top: 0, bottom: window.innerHeight };
}

/** `max-height` で制限していない場合の高さ（枠線を含む）を返す。 */
export function unclampedHeightOf(el: HTMLElement): number {
  const borders = el.offsetHeight - el.clientHeight;
  return el.scrollHeight + borders;
}
