import type { MouseEvent } from "react";
import { useFileTreeActions, type FileTreeNode } from "@/entities/file-tree";

/**
 * 行から右クリックのメニューを開く。
 *
 * 開く前に行へフォーカスを置く。メニューは開いたときのフォーカスを閉じた後の戻し先にする。
 * 右クリックの前にフォーカスが別の所にあっても、閉じた後は右クリックした行へ戻す。
 */
export function useRowMenuHandlers(node: FileTreeNode) {
  const { openContextMenu } = useFileTreeActions();

  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    openContextMenu(node, e.clientX, e.clientY);
  };

  return { onContextMenu };
}
