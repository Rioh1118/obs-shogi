import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeLayer } from "@/shared/ui/popover/useEscapeLayer";
import type { ResizeEdge } from "@/shared/ui/floating-note/floatingGeometry";
import { useAnchoredPos } from "@/shared/ui/floating-note/useAnchoredPos";
import { useNoteDrag, type DragKind } from "@/shared/ui/floating-note/useNoteDrag";
import "@/shared/ui/floating-note/FloatingNote.scss";

const WIDTH = 400;
const TOP_EDGES: ResizeEdge[] = ["nw", "n", "ne"];
const OTHER_EDGES: ResizeEdge[] = ["e", "w", "s", "se", "sw"];

type ResizeHandleProps = {
  edge: ResizeEdge;
  onStart: (e: ReactPointerEvent, kind: DragKind) => void;
};

function ResizeHandle({ edge, onStart }: ResizeHandleProps) {
  const handlePointerDown = (e: ReactPointerEvent) => {
    e.stopPropagation();
    onStart(e, edge);
  };

  return (
    <div
      className={`floating-note__resize floating-note__resize--${edge}`}
      onPointerDown={handlePointerDown}
    />
  );
}

type Props = {
  anchorEl: HTMLElement;
  onClose: () => void;
  closeTitle?: string;
  title: ReactNode;
  children: ReactNode;
};

/**
 * `anchorEl` の隣に表示して、移動と大きさの変更ができる付箋。開いている間だけマウントする。
 *
 * 別の対象の付箋にする場合は、`key` を変更する。利用者が変更した位置と大きさを、次の対象に残さないためである。
 */
export default function FloatingNote({ anchorEl, onClose, closeTitle, title, children }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const anchored = useAnchoredPos(anchorEl, WIDTH);
  const { geometry, isMoving, startDrag } = useNoteDrag(panelRef);
  useEscapeLayer(onClose);

  if (!anchored) return null;

  const { placement, ...anchoredBox } = anchored;
  const box = geometry ?? { ...anchoredBox, width: Math.min(WIDTH, window.innerWidth - 16) };
  const dragging = isMoving ? " floating-note--dragging" : "";

  return createPortal(
    <div
      ref={panelRef}
      className={`floating-note floating-note--${placement}${dragging}`}
      style={box}
      role="dialog"
      aria-modal="false"
    >
      <div className="floating-note__top-band" aria-hidden="true">
        {TOP_EDGES.map((edge) => (
          <ResizeHandle key={edge} edge={edge} onStart={startDrag} />
        ))}
      </div>

      <div className="floating-note__header">
        <div className="floating-note__title">{title}</div>

        <div
          className="floating-note__drag-area"
          onPointerDown={(e) => startDrag(e, "move")}
          aria-label="ドラッグして移動"
        >
          <div className="floating-note__drag-grip" aria-hidden="true" />
        </div>

        <div className="floating-note__header-right" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="floating-note__close"
            onClick={onClose}
            aria-label="閉じる"
            title={closeTitle}
          >
            ×
          </button>
        </div>
      </div>

      <div className="floating-note__body">{children}</div>

      {OTHER_EDGES.map((edge) => (
        <ResizeHandle key={edge} edge={edge} onStart={startDrag} />
      ))}
    </div>,
    document.body,
  );
}
