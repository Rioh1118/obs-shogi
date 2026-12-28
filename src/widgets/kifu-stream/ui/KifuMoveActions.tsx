import { memo, useEffect, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { menuItemIndexAfter } from "@/shared/lib/menuKeys";
import { useBesidePlacement } from "@/widgets/kifu-stream/ui/useBesidePlacement";
import { Trash2 } from "lucide-react";
import "@/widgets/kifu-stream/ui/KifuMenu.scss";

type Props = {
  open: boolean;
  busy: boolean;
  anchorRect: DOMRect | null;

  te: number;
  onClose: () => void;
  onTabOut: () => void;
  onDeleteFromHere: (te: number) => void;
};

function enabledItemsOf(menu: HTMLElement | null): HTMLButtonElement[] {
  return menu
    ? [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
    : [];
}

const KifuMoveActions = memo(function KifuMoveActions({
  open,
  busy,
  anchorRect,
  te,
  onClose,
  onTabOut,
  onDeleteFromHere,
}: Props) {
  const { selfRef, placement } = useBesidePlacement(open, anchorRect);
  const isShown = open && anchorRect !== null;

  useEffect(() => {
    if (!isShown) return;
    const menu = selfRef.current;
    (enabledItemsOf(menu)[0] ?? menu)?.focus({ preventScroll: true });
  }, [isShown, te, selfRef]);

  const handleDelete = () => {
    if (busy || te === 0) return;
    onDeleteFromHere(te);
    onClose();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      onTabOut();
      return;
    }
    const enabled = enabledItemsOf(selfRef.current);
    const next = menuItemIndexAfter(
      e,
      enabled.indexOf(document.activeElement as HTMLButtonElement),
      enabled.length,
    );
    if (next === null) return;
    e.preventDefault();
    enabled[next].focus();
  };

  if (!isShown) return null;

  const style: CSSProperties = placement
    ? { top: placement.top, left: placement.left }
    : { top: -9999, left: -9999 };

  return createPortal(
    <div
      ref={selfRef}
      className="kifu-menu"
      style={style}
      role="menu"
      aria-label={`${te}手目の操作`}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="kifu-menu__item kifu-menu__item--danger"
        role="menuitem"
        disabled={busy || te === 0}
        onClick={handleDelete}
      >
        <Trash2 size={16} aria-hidden="true" />
        <span>削除</span>
      </button>
    </div>,
    document.body,
  );
});

export default KifuMoveActions;
