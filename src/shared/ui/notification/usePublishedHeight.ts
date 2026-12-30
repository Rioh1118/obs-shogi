import { useLayoutEffect, type RefObject } from "react";

const published = new Set<string>();
const listeners = new Set<() => void>();

/** 画面の下端のバーの高さが変わるたびに `listener` を呼び出す。返す関数で解除する。 */
export function subscribePublishedHeights(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const announce = () => listeners.forEach((listener) => listener());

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
    const publish = () => {
      style.setProperty(property, `${el.offsetHeight}px`);
      announce();
    };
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
      announce();
    };
  }, [ref, property, isShown]);
}
