import { useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { placeBeside } from "@/shared/lib/popoverPlacement";
import { useFixedPlacement } from "@/shared/ui/popover/useFixedPlacement";
import "@/widgets/kifu-stream/ui/KifuActionMenu.scss";

type MenuProps = {
  label: string;
  anchorRect: DOMRect;
  ref?: RefObject<HTMLDivElement | null>;
  tabIndex?: number;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
};

/** 行の横に表示する、操作のメニュー。中を押した `pointerdown` は、`document` に届かない。 */
export function KifuActionMenu({
  label,
  anchorRect,
  ref,
  tabIndex,
  onKeyDown,
  children,
}: MenuProps) {
  const ownRef = useRef<HTMLDivElement>(null);
  const menuRef = ref ?? ownRef;
  const position = useFixedPlacement(menuRef, (size, viewport) =>
    placeBeside(anchorRect, size, viewport),
  );

  return createPortal(
    <div
      ref={menuRef}
      className="kifu-menu"
      style={position}
      role="menu"
      aria-label={label}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

type ItemProps = {
  icon: ReactNode;
  disabled: boolean;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
};

export function KifuActionItem({ icon, disabled, danger = false, onClick, children }: ItemProps) {
  return (
    <button
      type="button"
      className={danger ? "kifu-menu__item kifu-menu__item--danger" : "kifu-menu__item"}
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}

export function KifuActionDivider() {
  return <div className="kifu-menu__divider" role="separator" />;
}
