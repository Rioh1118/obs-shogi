import { useCallback, useEffect, useRef } from "react";
import type { ListImperativeAPI } from "react-window";

/**
 * 選択した行が変わった時点と、一覧の高さが小さくなった時点で、選択した行が表示される位置までスクロールする。
 *
 * 返した `listRef` と `onResize` は、react-window の `List` に渡す。
 */
export function useFollowActiveRow(activeIndex: number) {
  const listRef = useRef<ListImperativeAPI | null>(null);

  const follow = useCallback(() => {
    listRef.current?.scrollToRow({ index: activeIndex, align: "auto", behavior: "instant" });
  }, [activeIndex]);

  useEffect(follow, [follow]);

  const onResize = useCallback(
    (size: { height: number }, prev: { height: number }) => {
      if (size.height < prev.height) follow();
    },
    [follow],
  );

  return { listRef, onResize };
}
