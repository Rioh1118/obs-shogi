import type { KeyboardEvent, MouseEvent } from "react";
import { useFileTreeActions, type FileTreeNode } from "@/entities/file-tree";
import { opensRowMenu } from "@/shared/lib/menuKeys";

/**
 * 行から右クリックのメニューを開く。右クリックと、行にフォーカスがあるときの Shift+F10・メニューキー。
 *
 * どちらも開く前に行へフォーカスを置く。メニューは開いたときのフォーカスを閉じた後の戻し先にする。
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

  // 行の中の入力欄（改名）で押したキーは、その欄のもの。
  // キャプチャで聞くのは、dnd-kit の `listeners` と `onKeyDown` を取り合わないため。センサーに `KeyboardSensor` が
  // あると `listeners` も `onKeyDown` を持ち、同じ prop に並べると後に書いた方だけが効く（テストの `DndContext` は既定で持つ）
  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !opensRowMenu(e)) return;
    e.preventDefault();
    const row = e.currentTarget.getBoundingClientRect();
    openContextMenu(node, row.left, row.bottom);
  };

  return { onContextMenu, onKeyDownCapture };
}
