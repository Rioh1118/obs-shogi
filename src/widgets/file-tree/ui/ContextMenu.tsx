import { useEffect, useRef, type KeyboardEvent } from "react";
import { keepInViewport } from "@/shared/lib/keepInViewport";
import { menuItemIndexAfter } from "@/shared/lib/menuKeys";
import { useDismiss } from "@/shared/ui/popover/useDismiss";
import { useFixedPlacement } from "@/shared/ui/popover/useFixedPlacement";
import "@/widgets/file-tree/ui/ContextMenu.scss";

export type ContextMenuItem = {
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void | Promise<void>;
};

type Props = {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
};

function enabledItemsOf(menu: HTMLElement | null): HTMLButtonElement[] {
  return menu
    ? [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
    : [];
}

/** 位置を指定して表示するメニュー。開くと最初の項目に、キーか項目の選択で閉じると開く前の要素に、フォーカスを移動する。 */
export default function ContextMenu({ x, y, items, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<Element | null>(null);

  useEffect(() => {
    openerRef.current = document.activeElement;
    (enabledItemsOf(menuRef.current)[0] ?? menuRef.current)?.focus();
  }, []);

  const focusOpener = () => {
    const opener = openerRef.current;
    if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) {
      opener.focus();
    }
  };

  const closeByKey = () => {
    focusOpener();
    onClose();
  };

  useDismiss({
    onEscape: closeByKey,
    onPressOutside: onClose,
    inside: () => [menuRef.current],
  });
  const position = useFixedPlacement(menuRef, (size) => keepInViewport({ x, y }, size));

  const handleSelect = async (item: ContextMenuItem) => {
    focusOpener();
    try {
      await item.onClick();
    } finally {
      onClose();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      closeByKey();
      return;
    }
    const enabled = enabledItemsOf(menuRef.current);
    const focused = enabled.findIndex((item) => item === document.activeElement);
    const next = menuItemIndexAfter(e, focused, enabled.length);
    if (next === null) return;
    e.preventDefault();
    enabled[next].focus();
  };

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      style={position}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          className={`context-menu__item ${item.danger ? "context-menu__item--danger" : ""}`}
          role="menuitem"
          disabled={item.disabled}
          onClick={() => handleSelect(item)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
