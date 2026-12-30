import { useEffect, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import {
  moveGeometry,
  resizeGeometry,
  type Geometry,
  type ResizeEdge,
} from "@/shared/ui/floating-note/floatingGeometry";
import { subscribePublishedHeights } from "@/shared/ui/notification/usePublishedHeight";

export type DragKind = "move" | ResizeEdge;

type Drag = { kind: DragKind; x: number; y: number; from: Geometry };

/** ドラッグで、付箋の移動と大きさの変更をする。`geometry` は、利用者が変更するまで `null` である。 */
export function useNoteDrag(panelRef: RefObject<HTMLElement | null>) {
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  useEffect(
    () =>
      subscribePublishedHeights(() =>
        setGeometry((current) => current && moveGeometry(current, { dx: 0, dy: 0 })),
      ),
    [],
  );

  useEffect(() => {
    if (!drag) return;
    const { kind, x, y, from } = drag;

    const onMove = (e: PointerEvent) => {
      const offset = { dx: e.clientX - x, dy: e.clientY - y };
      setGeometry(
        kind === "move" ? moveGeometry(from, offset) : resizeGeometry(from, kind, offset),
      );
    };
    const onUp = () => setDrag(null);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag]);

  const startDrag = (e: ReactPointerEvent, kind: DragKind) => {
    const panel = panelRef.current;
    if (e.button !== 0 || !panel) return;

    const { top, left, width, height } = panel.getBoundingClientRect();
    setDrag({ kind, x: e.clientX, y: e.clientY, from: { top, left, width, height } });
    e.preventDefault();
  };

  return { geometry, isMoving: drag?.kind === "move", startDrag };
}
