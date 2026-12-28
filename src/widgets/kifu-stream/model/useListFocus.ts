import { useCallback, useEffect, type RefObject } from "react";
import { kifuRowId } from "@/widgets/kifu-stream/lib/rowId";

/**
 * 指し手の一覧のフォーカスを、一覧の要素と、現在の手の行のボタンだけに制限する。
 *
 * 返す3つの関数は、一覧をスクロールしない。`settleFocus` は、他の行にあるフォーカスを一覧に移動する。
 * `returnFocus` は、`opener` にフォーカスを戻す。戻せない場合は、一覧に移動する。
 */
export function useListFocus(listRef: RefObject<HTMLElement | null>, currentTesuu: number) {
  const focusList = useCallback(() => {
    listRef.current?.focus({ preventScroll: true });
  }, [listRef]);

  const settleFocus = useCallback(() => {
    const list = listRef.current;
    const focused = document.activeElement;
    if (!list || !focused || focused === list || !list.contains(focused)) return;
    if (focused.closest(`#${kifuRowId(currentTesuu)}`)) return;

    focusList();
  }, [listRef, currentTesuu, focusList]);

  useEffect(settleFocus, [settleFocus]);

  const returnFocus = useCallback(
    (opener: HTMLElement | null) => {
      opener?.focus({ preventScroll: true });
      if (!listRef.current?.contains(document.activeElement)) focusList();
    },
    [listRef, focusList],
  );

  return { focusList, settleFocus, returnFocus };
}
