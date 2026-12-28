import { useEffect, useState } from "react";

const SLACK = 8;

/** スクロールする要素の ref を返す。下にスクロールできる間、その要素に `data-more` 属性を設定する。 */
export function useScrollMore<T extends HTMLElement>(): (el: T | null) => void {
  const [el, setEl] = useState<T | null>(null);

  useEffect(() => {
    if (el) markMore(el);
  });

  useEffect(() => {
    if (!el) return;

    const update = () => markMore(el);
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const contents = new MutationObserver(update);
    contents.observe(el, { childList: true, subtree: true });

    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
      contents.disconnect();
    };
  }, [el]);

  return setEl;
}

function markMore(el: HTMLElement) {
  el.toggleAttribute("data-more", el.scrollHeight - el.scrollTop - el.clientHeight > SLACK);
}
