import { useEffect, useLayoutEffect, type RefObject } from "react";

/** 通知を重ねる領域の種類。数値が大きい種類を優先する */
const PRIORITY = { sidePanel: 0, workspace: 1, page: 2 } as const;

type AnchorKind = keyof typeof PRIORITY;

type Anchor = { element: HTMLElement; kind: AnchorKind };

const anchors = new Set<Anchor>();
const listeners = new Set<() => void>();

type AnchorOptions = {
  kind: AnchorKind;
  isActive?: boolean;
};

/**
 * 通知を重ねる領域として、要素を登録する。表示中の要素のうち、優先する種類の要素の左右の端に、通知の左右の端を合わせる。
 *
 * 登録する要素は、下端に `--bottom-bands-h` の余白を配置して、通知が最後の行を隠さないようにする。
 */
export function useNoticeAnchor(
  ref: RefObject<HTMLElement | null>,
  { kind, isActive = true }: AnchorOptions,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || !isActive) return;
    const anchor = { element, kind };
    anchors.add(anchor);
    listeners.forEach((listener) => listener());
    return () => {
      anchors.delete(anchor);
      listeners.forEach((listener) => listener());
    };
  }, [ref, kind, isActive]);
}

function currentAnchor(): { kind: AnchorKind; rect: DOMRect } | undefined {
  return [...anchors]
    .sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind])
    .map(({ element, kind }) => ({ kind, rect: element.getBoundingClientRect() }))
    .find(({ rect }) => rect.width > 0);
}

/** 通知の要素の左右の端を、登録した領域に合わせる。領域がない場合は、ウィンドウの幅にする。領域の種類を `data-notice-anchor` に設定する。 */
export function useAlignToNoticeAnchor(ref: RefObject<HTMLElement | null>, isShown: boolean): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !isShown) return;

    const align = () => {
      const anchor = currentAnchor();
      element.style.left = anchor ? `${anchor.rect.left}px` : "0px";
      element.style.right = anchor ? `${window.innerWidth - anchor.rect.right}px` : "0px";
      element.dataset.noticeAnchor = anchor?.kind ?? "window";
    };
    const observer = new ResizeObserver(align);
    const observeAnchors = () => {
      observer.disconnect();
      anchors.forEach(({ element: anchor }) => observer.observe(anchor));
      align();
    };

    observeAnchors();
    listeners.add(observeAnchors);
    window.addEventListener("resize", align);
    return () => {
      observer.disconnect();
      listeners.delete(observeAnchors);
      window.removeEventListener("resize", align);
    };
  }, [ref, isShown]);
}
