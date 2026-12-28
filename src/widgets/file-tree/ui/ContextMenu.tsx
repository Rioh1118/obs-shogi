import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { keepInViewport } from "@/shared/lib/keepInViewport";
import { menuItemIndexAfter } from "@/shared/lib/menuKeys";
import "@/widgets/file-tree/ui/ContextMenu.scss";

type ContextMenuItem = {
  id?: string;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void | Promise<void>;
};

type ContextMenuProps = {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  minWidth?: number;
};

function enabledItemsOf(menu: HTMLElement | null): HTMLButtonElement[] {
  return menu
    ? [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
    : [];
}

function focusBack(opener: HTMLElement | null) {
  if (opener && opener !== document.body && opener.isConnected) opener.focus();
}

function ContextMenu({ x, y, items, onClose, minWidth = 180 }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const isTop = useOverlayLayer(true);
  const [box, setBox] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    setBox(keepInViewport({ x, y }, { width: el.offsetWidth, height: el.offsetHeight }));
  }, [x, y]);

  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    (enabledItemsOf(menuRef.current)[0] ?? menuRef.current)?.focus();
  }, []);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const el = menuRef.current;
      if (!el) return;
      const target = e.target as Node | null;
      if (target && !el.contains(target)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
      if (!isUnmodified(e) || !isTop()) return;
      e.preventDefault();
      focusBack(openerRef.current);
      onClose();
    };

    window.addEventListener("pointerdown", handlePointerDown, {
      capture: true,
    });
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, {
        capture: true,
      });
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, isTop]);

  const handleItemClick = async (item: ContextMenuItem) => {
    if (item.disabled) return;
    focusBack(openerRef.current);
    try {
      await item.onClick();
    } finally {
      onClose();
    }
  };

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      focusBack(openerRef.current);
      onClose();
      return;
    }
    const enabled = enabledItemsOf(menuRef.current);
    const next = menuItemIndexAfter(
      e,
      enabled.indexOf(document.activeElement as HTMLButtonElement),
      enabled.length,
    );
    if (next === null) return;
    e.preventDefault();
    enabled[next].focus();
  };

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      style={{
        position: "fixed",
        left: box.left,
        top: box.top,
        minWidth,
        zIndex: 9999,
      }}
      tabIndex={-1}
      onKeyDown={handleMenuKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
      }}
    >
      {items.map((item, index) => (
        <button
          key={item.id ?? `${item.label}-${index}`}
          type="button"
          className={["context-menu__item", item.danger ? "context-menu__item--danger" : ""].join(
            " ",
          )}
          role="menuitem"
          disabled={item.disabled}
          onClick={() => handleItemClick(item)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export default ContextMenu;
