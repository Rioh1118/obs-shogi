import type { KeyboardEvent, MouseEvent } from "react";
import { useFileTreeActions, type FileTreeNode } from "@/entities/file-tree";
import { opensRowMenu } from "@/shared/lib/menuKeys";

export function useRowMenuHandlers(node: FileTreeNode) {
  const { openContextMenu } = useFileTreeActions();

  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    openContextMenu(node, e.clientX, e.clientY);
  };

  // `@dnd-kit/core` の `useDraggable` の `listeners` は、`KeyboardSensor` を使用する場合に
  // `onKeyDown` を含む。同じ要素に `onKeyDown` を設定すると、一方だけが有効になる。
  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !opensRowMenu(e)) return;
    e.preventDefault();
    const row = e.currentTarget.getBoundingClientRect();
    openContextMenu(node, row.left, row.bottom);
  };

  return { onContextMenu, onKeyDownCapture };
}
