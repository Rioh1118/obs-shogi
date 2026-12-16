import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { keepInViewport } from "@/shared/lib/keepInViewport";
import "./ContextMenu.scss";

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

/** 消えた要素と `<body>` へは返さない。返すと文書の先頭から Tab が始まる */
function focusBack(opener: HTMLElement | null) {
  if (opener && opener !== document.body && opener.isConnected) opener.focus();
}

/**
 * 右クリックのメニュー。
 *
 * 閉じるときのフォーカスの戻し先は、開いたときにフォーカスを持っていた要素。開く側は、開く前に
 * 自分（行）へフォーカスを置く。Escape・項目を選ぶときは戻し先へ返し、外を押したときは
 * 押した先に任せる。項目を選ぶときは**項目を走らせる前に**返す。削除の確認の `Modal` は、開いたときの
 * フォーカスを戻し先にするので、先に返さないと確認を閉じたときに `<body>` へ落ちる。
 */
function ContextMenu({ x, y, items, onClose, minWidth = 180 }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  // 開いている間だけマウントされる。Escape は最上位の1枚だけ → `overlayStack`
  const isTop = useOverlayLayer(true);
  // 自分の大きさが決まってからでないと丸められないので、まず開いた場所へ出す
  const [box, setBox] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    setBox(keepInViewport({ x, y }, { width: el.offsetWidth, height: el.offsetHeight }));
  }, [x, y]);

  // 戻し先は、メニューへ移す前に取る
  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    menuRef.current?.focus();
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
