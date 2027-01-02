import {
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { isUnmodified } from "@/shared/lib/keyEvent";
import "@/shared/ui/pane-splitter/PaneSplitter.scss";

const KEY_STEP = 16;

type Edge = "right" | "top" | "bottom";

const GROW_AND_SHRINK_KEYS: Record<Edge, readonly [grow: string, shrink: string]> = {
  right: ["ArrowRight", "ArrowLeft"],
  top: ["ArrowUp", "ArrowDown"],
  bottom: ["ArrowDown", "ArrowUp"],
};

function keyDirection(edge: Edge, key: string): -1 | 0 | 1 {
  const [grow, shrink] = GROW_AND_SHRINK_KEYS[edge];
  if (key === grow) return 1;
  if (key === shrink) return -1;
  return 0;
}

type Props = {
  /** `paneRef` のペインの辺のうち、境界になる辺 */
  edge: Edge;
  label: string;
  paneRef: RefObject<HTMLElement | null>;
  /**
   * ペインの大きさ（px）を受け取る。最小と最大に制限しない値である。
   *
   * 呼び出しから戻る前に、画面に反映する必要がある。キーで変更した直後と、ドラッグが終わった時点では、表示している
   * 大きさを測定して、もう一度呼び出す。
   */
  onResize: (size: number) => void;
  onReset: () => void;
  className: string;
};

export function PaneSplitter({ edge, label, paneRef, onResize, onReset, className }: Props) {
  const drag = useRef<{ startPointer: number; startSize: number; moved: boolean } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPointerFocused, setIsPointerFocused] = useState(false);

  const measure = () => {
    const rect = paneRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return edge === "right" ? rect.width : rect.height;
  };
  const pointerOf = (e: PointerEvent) => {
    if (edge === "right") return e.clientX;
    return edge === "bottom" ? e.clientY : -e.clientY;
  };
  const settleToRendered = () => onResize(measure());

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startPointer: pointerOf(e), startSize: measure(), moved: false };
    setIsDragging(true);
  };

  const focusWithoutSelectingText = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsPointerFocused(true);
    e.currentTarget.focus({ preventScroll: true });
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    const delta = pointerOf(e) - current.startPointer;
    if (delta === 0 && !current.moved) return;
    current.moved = true;
    onResize(current.startSize + delta);
  };

  const handlePointerEnd = () => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    setIsDragging(false);
    if (current.moved) settleToRendered();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    setIsPointerFocused(false);
    const direction = keyDirection(edge, e.key);
    if (direction === 0 || !isUnmodified(e)) return;
    e.preventDefault();
    onResize(measure() + direction * KEY_STEP);
    settleToRendered();
  };

  return (
    <div
      className={`pane-splitter pane-splitter--${edge} ${className}`}
      role="separator"
      aria-orientation={edge === "right" ? "vertical" : "horizontal"}
      aria-label={label}
      tabIndex={0}
      data-dragging={isDragging || undefined}
      data-pointer-focused={isPointerFocused || undefined}
      onPointerDown={handlePointerDown}
      onMouseDown={focusWithoutSelectingText}
      onBlur={() => setIsPointerFocused(false)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
    />
  );
}
