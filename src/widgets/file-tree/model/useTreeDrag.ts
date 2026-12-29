import { useMemo } from "react";
import {
  closestCenter,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useFileTree } from "@/entities/file-tree";
import { buildNodeMap, canMoveInto, DROP_ID, type DropData } from "@/widgets/file-tree/lib/dnd";

// `@dnd-kit/core` の `useSensor` は、options の参照が変わると別の値を返す。
// その結果、`DndContext` の値を読み取る全部の行を再レンダーする。
const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 6 } };

const collisionDetection: CollisionDetection = (args) => {
  const collisions = pointerWithin(args);
  if (collisions.length === 0) return closestCenter(args);

  const rows = collisions.filter((c) => c.id !== DROP_ID.blank);
  return rows.length > 0 ? rows : collisions;
};

/** 行のドラッグで項目を移動する。戻り値を `DndContext` に渡す。 */
export function useTreeDrag() {
  const { fileTree, moveNode } = useFileTree();
  const nodeMap = useMemo(() => buildNodeMap(fileTree), [fileTree]);
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));

  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    const node = nodeMap.get(String(active.id));
    const target = over?.data.current as DropData | undefined;
    const destDir = target?.destDir ?? fileTree?.path;
    if (!node || !destDir || !canMoveInto(node, destDir)) return;

    await moveNode(node, destDir); // async-result-ignored: 失敗は `error` または `conflict` に保持して、画面またはダイアログが表示する
  };

  return { sensors, collisionDetection, onDragEnd };
}
