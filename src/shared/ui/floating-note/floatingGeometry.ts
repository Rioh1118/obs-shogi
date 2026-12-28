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

/** タイトルバーと、その下に表示している通知のバーの、下端の位置（px）を返す。付箋の位置の上限に使用する。 */
export function topBandsBottom(): number {
  const bar = document.querySelector(".titlebar")?.getBoundingClientRect().bottom ?? 0;
  const root = getComputedStyle(document.documentElement);
  const band = (name: string) => Number.parseFloat(root.getPropertyValue(name)) || 0;
  return bar + band("--notice-bands-h") + band("--update-band-h");
}

export function computeAnchoredPos(
  anchorEl: HTMLElement,
  width: number,
  ceiling = topBandsBottom(),
): AnchoredPos {
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const gap = 8;

  const w = Math.min(width, vw - margin * 2);
  const left = clamp(rect.left, margin, Math.max(margin, vw - w - margin));

  const anchorTop = clamp(rect.top, ceiling, vh);
  const anchorBottom = clamp(rect.bottom, ceiling, vh);

  const spaceBelow = vh - anchorBottom - gap - margin;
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
  ceiling = topBandsBottom(),
): Geometry {
  const m = VIEWPORT_MARGIN;
  return {
    ...start,
    top: clamp(start.top + dy, ceiling + m, window.innerHeight - start.height - m),
    left: clamp(start.left + dx, m, window.innerWidth - start.width - m),
  };
}

export function resizeGeometry(
  start: Geometry,
  edge: ResizeEdge,
  { dx, dy }: Offset,
  ceiling = topBandsBottom(),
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
    next.height = clamp(height + dy, MIN_HEIGHT, window.innerHeight - top - m);
  }
  if (edge.includes("n")) {
    next.top = clamp(top + dy, ceiling + m, top + height - MIN_HEIGHT);
    next.height = top + height - next.top;
  }
  return next;
}
