import type { RefObject } from "react";

/** 利用者が変更したペインの大きさを、設定する関数と、取り消す関数。 */
export type PaneLength = {
  set: (px: number) => void;
  reset: () => void;
};

/** ペインの大きさを、`rootRef` の要素の CSS 変数 `property` に保存する。 */
export function paneLengthIn(
  rootRef: RefObject<HTMLElement | null>,
  property: `--${string}`,
): PaneLength {
  return {
    set: (px) => rootRef.current?.style.setProperty(property, `${px}px`),
    reset: () => rootRef.current?.style.removeProperty(property),
  };
}
