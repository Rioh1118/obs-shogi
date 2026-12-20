import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { isUnmodified } from "@/shared/lib/keyEvent";
import "@/shared/ui/pane-splitter/PaneSplitter.scss";

/** 矢印キー1回で動かす量（px）。`space.8` */
const KEY_STEP = 16;

type Edge = "right" | "top";

/** 押したキーが、大きさを増やす向き（1）か減らす向き（-1）か。向きと関係の無いキーは 0 */
function keyDirection(edge: Edge, key: string): -1 | 0 | 1 {
  const [grow, shrink] = edge === "right" ? ["ArrowRight", "ArrowLeft"] : ["ArrowUp", "ArrowDown"];
  if (key === grow) return 1;
  if (key === shrink) return -1;
  return 0;
}

type Props = {
  /** 仕切りが `paneRef` のペインのどの辺にあるか。右の辺なら右へ引くと広がり、上の辺なら上へ引くと高くなる */
  edge: Edge;
  /** 何の大きさを変えるか（「サイドバーの幅」）。読み上げの名前 */
  label: string;
  /** 大きさを変えるペイン。ドラッグもキーも、いま描かれている大きさから動かす */
  paneRef: RefObject<HTMLElement | null>;
  /**
   * 利用者が決めた大きさ（px）。最小と最大は、受け取った側が掛ける。
   * 置いたら直後に測り直して、見えている大きさで呼び直すので、描かれる大きさへは呼ばれた中で反映する
   */
  onResize: (size: number) => void;
  /** 既定の大きさに戻す */
  onReset: () => void;
  /** 置き場は組む画面が決める */
  className: string;
};

/**
 * 2つのペインの境界の線に重ね、ドラッグ・ダブルクリック・矢印キーで片方の大きさを変える。
 *
 * 規則は `design-system/design_system/components/pane-splitter.md`。
 */
export function PaneSplitter({ edge, label, paneRef, onResize, onReset, className }: Props) {
  const drag = useRef<{ startPointer: number; startSize: number; moved: boolean } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const measure = () => {
    const rect = paneRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return edge === "right" ? rect.width : rect.height;
  };
  const pointerOf = (e: PointerEvent) => (edge === "right" ? e.clientX : -e.clientY);
  // 最大を越えた分を残すと、ウィンドウを広げたときにその分まで広がる。見えている大きさに置き直す
  const settleToRendered = () => onResize(measure());

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startPointer: pointerOf(e), startSize: measure(), moved: false };
    setIsDragging(true);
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
    // 押して離しただけで値を置くと、大きさがウィンドウの式から外れて固定される
    if (current.moved) settleToRendered();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const direction = keyDirection(edge, e.key);
    // ⌥← などは部品を素通りし、作業画面の割り当てになる（`docs/spec/features/keybindings.md` の「固定のキー」）
    if (direction === 0 || !isUnmodified(e)) return;
    // 作業画面のどこでも受ける棋譜の移動のキーに、同じ矢印を渡さない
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
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
    />
  );
}
