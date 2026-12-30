export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export type Geometry = { top: number; left: number; width: number; height: number };

export type AnchoredPos = {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  placement: "top" | "bottom";
};

type Offset = { dx: number; dy: number };

const VIEWPORT_MARGIN = 4;
const MIN_WIDTH = 280;
const MIN_HEIGHT = 180;

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** タイトルバーの下端の位置（px）を返す。付箋の位置の上限に使用する。 */
function titlebarBottom(): number {
  return document.querySelector(".titlebar")?.getBoundingClientRect().bottom ?? 0;
}

/** 画面の下端に重ねて表示している通知のバーの、上端の位置（px）を返す。付箋の位置の下限に使用する。 */
export function bottomBandsTop(): number {
  const root = getComputedStyle(document.documentElement);
  const heightOf = (name: string) => Number.parseFloat(root.getPropertyValue(name)) || 0;
  return window.innerHeight - heightOf("--notice-bands-h") - heightOf("--update-band-h");
}

export function computeAnchoredPos(
  anchorEl: HTMLElement,
  width: number,
  ceiling = titlebarBottom(),
  floor = bottomBandsTop(),
): AnchoredPos {
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const gap = 8;

  const w = Math.min(width, vw - margin * 2);
  const left = clamp(rect.left, margin, Math.max(margin, vw - w - margin));

  const anchorTop = clamp(rect.top, ceiling, floor);
  const anchorBottom = clamp(rect.bottom, ceiling, floor);

  const spaceBelow = floor - anchorBottom - gap - margin;
  const spaceAbove = anchorTop - ceiling - gap - margin;
  const placeBelow = spaceBelow >= 180 || spaceBelow >= spaceAbove;

  if (placeBelow) {
    return {
      left,
      top: anchorBottom + gap,
      maxHeight: Math.max(140, spaceBelow),
      placement: "bottom",
    };
  }

  return {
    left,
    bottom: vh - anchorTop + gap,
    maxHeight: Math.max(140, spaceAbove),
    placement: "top",
  };
}

export function moveGeometry(
  start: Geometry,
  { dx, dy }: Offset,
  ceiling = titlebarBottom(),
  floor = bottomBandsTop(),
): Geometry {
  const m = VIEWPORT_MARGIN;
  return {
    ...start,
    top: clamp(start.top + dy, ceiling + m, floor - start.height - m),
    left: clamp(start.left + dx, m, window.innerWidth - start.width - m),
  };
}

export function resizeGeometry(
  start: Geometry,
  edge: ResizeEdge,
  { dx, dy }: Offset,
  ceiling = titlebarBottom(),
  floor = bottomBandsTop(),
): Geometry {
  const m = VIEWPORT_MARGIN;
  const { top, left, width, height } = start;
  const next = { ...start };

  if (edge.includes("e")) {
    next.width = clamp(width + dx, MIN_WIDTH, window.innerWidth - left - m);
  }
  if (edge.includes("w")) {
    next.left = clamp(left + dx, m, left + width - MIN_WIDTH);
    next.width = left + width - next.left;
  }
  if (edge.includes("s")) {
    next.height = clamp(height + dy, MIN_HEIGHT, floor - top - m);
  }
  if (edge.includes("n")) {
    next.top = clamp(top + dy, ceiling + m, top + height - MIN_HEIGHT);
    next.height = top + height - next.top;
  }
  return next;
}
