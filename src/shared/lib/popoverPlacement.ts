/** サーフェスの大きさか、画面の大きさ */
type Size = { width: number; height: number };

/** サーフェスを置く基準の矩形。`getBoundingClientRect` の値をそのまま渡せる */
type AnchorRect = Pick<DOMRect, "top" | "left" | "right" | "bottom" | "height">;

/** 横に置いたサーフェスの位置。`side` はサーフェスが基準のどちら側に出たか */
export type BesidePlacement = { top: number; left: number; side: "right" | "left" };

/** 画面の端（`placeDropDown` の上下は、渡した `bounds` の端）から空ける幅 */
export const VIEWPORT_MARGIN = 8;
/** 横に置くとき、基準の矩形から空ける幅 */
const SIDE_GAP = 8;
/** 下か上に置くとき、基準の矩形から空ける幅 */
const DROP_GAP = 6;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * 基準の矩形の右にサーフェスを置く位置を返す。右に入らなければ左へ反転し、縦は基準の中心に合わせる。
 *
 * どちらの向きでも、最後に画面の端から `VIEWPORT_MARGIN` の内側へ寄せる。
 * 行の操作（一覧の行の横）と分岐の操作（分岐メニューの行の横）は、どちらも行の横に出すサーフェスで
 * 置き方が同じなので、この1つを共有する。
 */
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

/**
 * 基準の矩形の下に、右端を揃えてサーフェスを置く位置を返す。下に入らなければ上へ、
 * どちらにも入らなければ下に置いて画面の内側へ寄せる。
 */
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

/** 選択の欄の一覧の位置と、高さの上限 */
export type DropDownPlacement = { top: number; left: number; maxHeight: number };

/** 一覧を収める縦の範囲 */
type VerticalBounds = { top: number; bottom: number };

/**
 * 選択の欄の一覧を、ボタンの下に置く位置と高さの上限を返す。
 *
 * 下に入りきれば下。入らなければ、上下のうち余地の大きい方に置き、高さの上限をその余地にする。
 * 余地は `bounds` の中で数える。`menu.height` には、高さを抑える前の中身の高さを渡す。
 *
 * 横はボタンの左端に揃え、画面の端から `VIEWPORT_MARGIN` の内側へ寄せる。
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

/**
 * `button` を包む最も近い `position: fixed` の祖先の上端と下端。無ければウィンドウ。
 *
 * 一覧をモーダルの中で開くとき、上下に余地があるかをモーダルの上端と下端で測るため
 */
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

/** 高さの上限で切られる前の高さ（境界線を含む） */
export function unclampedHeightOf(el: HTMLElement): number {
  const borders = el.offsetHeight - el.clientHeight;
  return el.scrollHeight + borders;
}
