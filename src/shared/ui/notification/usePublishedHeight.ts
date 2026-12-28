import { useLayoutEffect, type RefObject } from "react";

/**
 * 要素の高さを、`:root` のカスタムプロパティ `property` に設定する。`isShown` が偽の場合は、カスタムプロパティを削除する。
 */
export function usePublishedHeight(
  ref: RefObject<HTMLElement | null>,
  property: string,
  isShown: boolean,
): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !isShown) return;

    const { style } = document.documentElement;
    const publish = () => style.setProperty(property, `${el.offsetHeight}px`);
    publish();

    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      style.removeProperty(property);
    };
  }, [ref, property, isShown]);
}
