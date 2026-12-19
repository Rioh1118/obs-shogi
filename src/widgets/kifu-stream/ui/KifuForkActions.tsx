import { memo, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useBesidePlacement } from "@/widgets/kifu-stream/ui/useBesidePlacement";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import "@/widgets/kifu-stream/ui/KifuMenu.scss";

type Props = {
  open: boolean;
  busy: boolean;

  canUp: boolean;
  canDown: boolean;

  anchorRect: DOMRect | null;
  onClose: () => void;

  onUp: () => void;
  onDown: () => void;
  onDelete: () => void;
};

const KifuForkActions = memo(function KifuForkActions({
  open,
  busy,
  canUp,
  canDown,
  anchorRect,
  onClose,
  onUp,
  onDown,
  onDelete,
}: Props) {
  const { selfRef, placement } = useBesidePlacement(open, anchorRect);

  const handleUp = () => {
    if (busy || !canUp) return;
    onUp();
    onClose();
  };

  const handleDown = () => {
    if (busy || !canDown) return;
    onDown();
    onClose();
  };

  const handleDelete = () => {
    if (busy) return;
    onDelete();
    onClose();
  };

  if (!open || !anchorRect) return null;

  const style: CSSProperties = placement
    ? { top: placement.top, left: placement.left }
    : { top: -9999, left: -9999 };

  return createPortal(
    <div
      ref={selfRef}
      className="kifu-menu"
      style={style}
      role="menu"
      aria-label="分岐の操作"
      onPointerDown={(e) => {
        // `KifuStreamList` が document で受ける外側の押下へ届かせない。届くと分岐メニューが閉じる
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="kifu-menu__item"
        role="menuitem"
        disabled={busy || !canUp}
        onClick={handleUp}
      >
        <ChevronUp size={16} aria-hidden="true" />
        <span>上へ</span>
      </button>

      <button
        type="button"
        className="kifu-menu__item"
        role="menuitem"
        disabled={busy || !canDown}
        onClick={handleDown}
      >
        <ChevronDown size={16} aria-hidden="true" />
        <span>下へ</span>
      </button>

      <div className="kifu-menu__divider" role="separator" />

      <button
        type="button"
        className="kifu-menu__item kifu-menu__item--danger"
        role="menuitem"
        disabled={busy}
        onClick={handleDelete}
      >
        <Trash2 size={16} aria-hidden="true" />
        <span>削除</span>
      </button>
    </div>,
    document.body,
  );
});

export default KifuForkActions;
