import { isImeComposing } from "@/shared/lib/keyEvent";
import { placeDropDown } from "@/shared/lib/popoverPlacement";

/** 全文を出す吹き出しの要素の id。置き場所は `FileTree` */
export const NAME_TOOLTIP_ID = "filetree-tooltip";

/**
 * ポインタが名前と吹き出しの両方から外れてから、消すまで待つ長さ。名前と吹き出しの間には隙間があり、
 * 名前から吹き出しへ移る間は、どちらからも外れている
 */
export const NAME_TOOLTIP_HIDE_DELAY_MS = 300;

/** 何で出したか。ポインタで出したものはポインタの位置で、フォーカスで出したものはフォーカスが外れて消す */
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

// 吹き出しはポインタを受けない（`pointer-events: none`）。受けると、すぐ下の行に重なった所で
// その行を押せなくなる。上に載っているかは、ポインタの位置で見る
function followPointer(e: PointerEvent) {
  if (!shown) return;
  if (contains(shown.anchor, e.clientX, e.clientY) || contains(tooltip(), e.clientX, e.clientY)) {
    cancelHide();
  } else {
    hideSoon();
  }
}

// 吹き出しの上からウィンドウの外へ出た。吹き出しはポインタを受けないので、吹き出しの `pointerleave` は起きない
function hideOnLeavingWindow(e: PointerEvent) {
  if (e.relatedTarget === null) hideSoon();
}

// Escape は `preventDefault()` しない。吹き出しはフォーカスを持たないので、同じ Escape でフォーカスのある部品も動く
function hideOnEscape(e: KeyboardEvent) {
  if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
  hideNameTooltip();
}

/**
 * `anchor` の下に全文を出す。下に入らなければ上に出し、`anchor` の行には重ねない。
 *
 * `at` はポインタが名前に入った位置。出ている吹き出しの上なら替えない。吹き出しは次の行の名前に重なるので、
 * 吹き出しへ下りたポインタはその名前にも入る
 */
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

/** `anchor` に出しているときだけ消す。別の名前に移った後で、前の名前の後始末が消さないように */
export function hideNameTooltipFor(anchor: HTMLElement) {
  if (shown?.anchor === anchor) hideNameTooltip();
}

/**
 * ポインタが名前から外れた。ポインタで出したものだけ、待ってから消す。待つ間に名前か吹き出しの上へ
 * 戻れば `followPointer` が取り消す。フォーカスで出したものは、別の名前から外れたポインタでは消さない
 */
export function hideNameTooltipSoon() {
  if (shown?.by === "pointer") hideSoon();
}
