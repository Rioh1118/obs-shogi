import { useLayoutEffect, type RefObject } from "react";
import { focusKifuList } from "@/features/kifu-navigation-keys";

/** `rootRef` の中にフォーカスがある状態で表示を終了した場合に、棋譜の指し手の一覧にフォーカスを移動する。 */
export function useReturnFocusToKifuList(rootRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    return () => {
      if (root?.contains(document.activeElement)) queueMicrotask(focusKifuList);
    };
  }, [rootRef]);
}
