import { useLayoutEffect, type RefObject } from "react";

const published = new Set<string>();

function publishCount() {
  const { dataset } = document.documentElement;
  if (published.size > 0) dataset.bottomBands = String(published.size);
  else delete dataset.bottomBands;
}

/**
 * 要素の高さを、`:root` のカスタムプロパティ `property` に設定する。`isShown` が偽の場合は、カスタムプロパティを削除する。
 * 設定している要素の数を、`:root` の `data-bottom-bands` に設定する。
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
    published.add(property);
    publishCount();

    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      style.removeProperty(property);
      published.delete(property);
      publishCount();
    };
  }, [ref, property, isShown]);
}
