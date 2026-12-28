import { isImeComposing } from "@/shared/lib/keyEvent";
import { placeDropDown } from "@/shared/lib/popoverPlacement";

export const NAME_TOOLTIP_ID = "filetree-tooltip";

export const NAME_TOOLTIP_HIDE_DELAY_MS = 300;

type ShownBy = "pointer" | "focus";

type Popover = HTMLElement & { showPopover?: () => void; hidePopover?: () => void };

let shown: { anchor: HTMLElement; by: ShownBy } | null = null;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

function tooltip(): Popover | null {
  return document.getElementById(NAME_TOOLTIP_ID);
}

function cancelHide() {
  clearTimeout(hideTimer);
  hideTimer = undefined;
}

function hideSoon() {
  if (hideTimer === undefined) hideTimer = setTimeout(hideNameTooltip, NAME_TOOLTIP_HIDE_DELAY_MS);
}

const contains = (el: Element | null, x: number, y: number) => {
  const r = el?.getBoundingClientRect();
  return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

function followPointer(e: PointerEvent) {
  if (!shown) return;
  if (contains(shown.anchor, e.clientX, e.clientY) || contains(tooltip(), e.clientX, e.clientY)) {
    cancelHide();
  } else {
    hideSoon();
  }
}

function hideOnLeavingWindow(e: PointerEvent) {
  if (e.relatedTarget === null) hideSoon();
}

function hideOnEscape(e: KeyboardEvent) {
  if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
  hideNameTooltip();
}

export function showNameTooltip(
  anchor: HTMLElement,
  name: string,
  by: ShownBy,
  at?: { x: number; y: number },
) {
  const pop = tooltip();
  if (!pop?.showPopover) return;
  if (at && shown?.by === "pointer" && shown.anchor !== anchor && contains(pop, at.x, at.y)) return;
  cancelHide();
  shown = { anchor, by };

  pop.textContent = name;
  pop.style.position = "fixed";
  pop.showPopover();
  document.addEventListener("keydown", hideOnEscape);
  if (by === "pointer") {
    document.addEventListener("pointermove", followPointer);
    document.addEventListener("pointerout", hideOnLeavingWindow);
  } else {
    document.removeEventListener("pointermove", followPointer);
    document.removeEventListener("pointerout", hideOnLeavingWindow);
  }

  const { top, left } = placeDropDown(
    anchor.getBoundingClientRect(),
    { width: pop.offsetWidth, height: pop.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
  );
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

function hideNameTooltip() {
  cancelHide();
  shown = null;
  document.removeEventListener("keydown", hideOnEscape);
  document.removeEventListener("pointermove", followPointer);
  document.removeEventListener("pointerout", hideOnLeavingWindow);
  tooltip()?.hidePopover?.();
}

export function hideNameTooltipFor(anchor: HTMLElement) {
  if (shown?.anchor === anchor) hideNameTooltip();
}

export function hideNameTooltipSoon() {
  if (shown?.by === "pointer") hideSoon();
}
