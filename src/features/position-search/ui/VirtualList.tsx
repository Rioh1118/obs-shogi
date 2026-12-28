import { useCallback, useEffect, useRef, type CSSProperties } from "react";
import { List, type Align, type ListImperativeAPI, type ListProps } from "react-window";

type VirtualListAlign = Align;

type VirtualScrollBehavior = "auto" | "instant" | "smooth";

type VirtualListBaseProps<RowProps extends object> = {
  className?: string;
  style?: CSSProperties;

  role?: string;
  "aria-label"?: string;
  tabIndex?: number;

  rowCount: number;
  rowHeight: ListProps<RowProps>["rowHeight"];
  rowComponent: ListProps<RowProps>["rowComponent"];
  rowProps: ListProps<RowProps>["rowProps"];

  overscanCount?: number;

  followIndex?: number | null;
  followAlign?: VirtualListAlign;
  followBehavior?: VirtualScrollBehavior;
};

export function VirtualList<RowProps extends object>({
  className,
  style,
  role,
  "aria-label": ariaLabel,
  tabIndex,
  rowCount,
  rowHeight,
  rowComponent,
  rowProps,
  overscanCount = 6,
  followIndex = null,
  followAlign = "smart",
  followBehavior = "instant",
}: VirtualListBaseProps<RowProps>) {
  const listRef = useRef<ListImperativeAPI | null>(null);

  const follow = useCallback(() => {
    if (followIndex == null) return;
    listRef.current?.scrollToRow({
      index: followIndex,
      align: followAlign,
      behavior: followBehavior,
    });
  }, [followIndex, followAlign, followBehavior]);

  useEffect(follow, [follow]);

  const onResize = useCallback(
    (size: { height: number }, prev: { height: number }) => {
      if (size.height >= prev.height) return;
      follow();
    },
    [follow],
  );

  return (
    <List<RowProps>
      className={className}
      // react-window の `List` は、`role="list"` の後に残りの props を展開するので、`role` を上書きできる。
      role={role}
      aria-label={ariaLabel}
      tabIndex={tabIndex}
      style={{ height: "100%", ...style }}
      rowCount={rowCount}
      rowHeight={rowHeight}
      rowComponent={rowComponent}
      rowProps={rowProps}
      overscanCount={overscanCount}
      onResize={onResize}
      listRef={listRef}
    />
  );
}
