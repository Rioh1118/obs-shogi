import { useLayoutEffect, useState, type RefObject } from "react";

/** 横の区間。左端と右端の x（px） */
export type Span = { left: number; right: number };

const widthOf = (span: Span) => span.right - span.left;

/**
 * `within` のうち、`occupied` のどれにも掛からない最も広い区間。空きが無ければ幅 0 の区間を返す。
 * `occupied` は重なっていても、並んでいなくてもよい。
 */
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

/** 中身として数える要素。ボタン・画像は要素ごと、文字は文字を直に持つ要素で数える */
const CONTENT = "button, a, input, img, svg";

/**
 * 上の帯で、押せるものと文字が占める横の区間。
 *
 * 帯を割る要素（見出しの行や `flex: 1` で伸びる入れ物）は空きも含むので数えず、中身の要素だけを数える。
 */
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

/**
 * 1行の通知が、本文を省いて題と閉じるまでを出すのに要る幅。
 * 本文は `flex: 1 1 0` で縮むので数えず、題は省かずに出せる幅（`scrollWidth`）で数える。
 */
function minimumWidth(line: HTMLElement, textClass: string, titleClass: string): number {
  const style = getComputedStyle(line);
  const children = [...line.children];
  const gap = parseFloat(style.columnGap) || 0;
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  return children.reduce(
    (sum, child) => {
      if (child.classList.contains(textClass)) return sum;
      // 記号は `<svg>` で `offsetWidth` を持たないので、`getBoundingClientRect` の幅で数える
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
  /** 本文の要素の class。空きが狭ければ省かれるので、要る幅に数えない */
  textClass: string;
  /** 題の要素の class。省かずに出せることを要る幅の条件にする */
  titleClass: string;
};

/**
 * 1行の通知を、上の帯の空きの中央に置く。空きに題が収まらなければ、置けないと返す。
 *
 * 置ける間は、空きの中央と幅を `--notice-line-center`・`--notice-line-room` として要素に書く。
 * 上の帯が無い画面（起動、最初のフォルダ選択）では何もしない。置き場は SCSS の既定（ウィンドウの中央）になる。
 *
 * **一度置けないと判断した通知は、ウィンドウを広げても戻さない。** 消えるまで数秒の通知が行き来すると、
 * そのたびに帯の高さのぶん作業画面が上下する。
 *
 * @param noticeId 出ている通知。替わったら測り直す
 * @returns その通知を上の帯に置けないか
 */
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
