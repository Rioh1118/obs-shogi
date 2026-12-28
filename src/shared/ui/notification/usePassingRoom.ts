import { useLayoutEffect, useState, type RefObject } from "react";

export type Span = { left: number; right: number };

const widthOf = (span: Span) => span.right - span.left;

export function widestGap(occupied: Span[], within: Span): Span {
  let widest: Span = { left: within.left, right: within.left };
  let from = within.left;
  const consider = (to: number) => {
    const gap = { left: from, right: Math.min(to, within.right) };
    if (widthOf(gap) > widthOf(widest)) widest = gap;
  };

  for (const span of [...occupied].sort((a, b) => a.left - b.left)) {
    if (span.left > from) consider(span.left);
    from = Math.max(from, span.right);
  }
  if (within.right > from) consider(within.right);
  return widest;
}

const CONTENT = "button, a, input, img, svg";

function occupiedSpans(titlebar: HTMLElement): Span[] {
  const spans: Span[] = [];
  for (const el of titlebar.querySelectorAll<HTMLElement | SVGElement>("*")) {
    const hasText = [...el.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    );
    if (!el.matches(CONTENT) && !hasText) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0) spans.push({ left: rect.left, right: rect.right });
  }
  return spans;
}

function minimumWidth(line: HTMLElement, textClass: string, titleClass: string): number {
  const style = getComputedStyle(line);
  const children = [...line.children];
  const gap = parseFloat(style.columnGap) || 0;
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  return children.reduce(
    (sum, child) => {
      if (child.classList.contains(textClass)) return sum;
      return (
        sum +
        (child.classList.contains(titleClass)
          ? child.scrollWidth
          : child.getBoundingClientRect().width)
      );
    },
    padding + gap * Math.max(children.length - 1, 0),
  );
}

type Options = {
  textClass: string;
  titleClass: string;
};

export function usePassingRoom(
  lineRef: RefObject<HTMLElement | null>,
  noticeId: string | undefined,
  { textClass, titleClass }: Options,
): boolean {
  const [roomlessId, setRoomlessId] = useState<string | null>(null);
  const isRoomless = noticeId !== undefined && noticeId === roomlessId;

  useLayoutEffect(() => {
    const line = lineRef.current;
    const titlebar = document.querySelector<HTMLElement>(".titlebar");
    if (!line || !titlebar || noticeId === undefined || isRoomless) return;

    const place = () => {
      const bar = titlebar.getBoundingClientRect();
      const gap = widestGap(occupiedSpans(titlebar), { left: bar.left, right: bar.right });
      if (widthOf(gap) < minimumWidth(line, textClass, titleClass)) {
        setRoomlessId(noticeId);
        return;
      }
      line.style.setProperty("--notice-line-center", `${(gap.left + gap.right) / 2}px`);
      line.style.setProperty("--notice-line-room", `${widthOf(gap)}px`);
    };
    place();

    const observer = new ResizeObserver(place);
    observer.observe(titlebar);
    return () => observer.disconnect();
  }, [lineRef, noticeId, isRoomless, textClass, titleClass]);

  return isRoomless;
}
