import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import type { FileTreeNode } from "@/entities/file-tree";
import { DROP_ID, parentDir, type DropData } from "@/widgets/file-tree/lib/dnd";

/**
 * 棋譜またはフォルダの行を、ドラッグの対象と、ドロップの対象にする。
 *
 * フォルダの行にドロップするとそのフォルダに、棋譜の行にドロップするとその棋譜のフォルダに移動する。
 */
export function useRowDrag(node: FileTreeNode, { disabled }: { disabled: boolean }) {
  const drag = useDraggable({ id: node.path, disabled });
  const drop = useDroppable({
    id: node.isDirectory ? DROP_ID.dir(node.path) : DROP_ID.file(node.path),
    data: { destDir: node.isDirectory ? node.path : parentDir(node.path) } satisfies DropData,
  });

  const ref = (el: HTMLDivElement | null) => {
    drag.setNodeRef(el);
    drop.setNodeRef(el);
  };

  return {
    rowProps: { ref, ...drag.attributes, ...drag.listeners },
    transform: CSS.Translate.toString(drag.transform),
    isDragging: drag.isDragging,
    isOver: drop.isOver,
  };
}
