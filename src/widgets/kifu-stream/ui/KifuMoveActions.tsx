import { useEffect, useRef, type KeyboardEvent } from "react";
import { Trash2 } from "lucide-react";
import { keepInViewport } from "@/shared/lib/keepInViewport";
import { menuItemIndexAfter } from "@/shared/lib/menuKeys";
import { useDismiss } from "@/shared/ui/popover/useDismiss";
import { KifuActionItem, KifuActionMenu } from "@/widgets/kifu-stream/ui/KifuActionMenu";

type Props = {
  te: number;
  /** メニューの左上の位置。ウィンドウの中に入らない場合は、入る位置に変更する。 */
  at: { x: number; y: number };
  busy: boolean;
  onDelete: () => void;
  onClose: () => void;
  /** Escape キーまたは Tab キーで閉じる場合に呼び出す。 */
  onCloseByKey: () => void;
};

function enabledItemsOf(menu: HTMLElement | null): HTMLButtonElement[] {
  return menu
    ? [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
    : [];
}

/** 指し手の操作のメニュー。マウントした時点で、最初の項目にフォーカスを移動する。 */
export default function KifuMoveActions({ te, at, busy, onDelete, onClose, onCloseByKey }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss({
    onEscape: onCloseByKey,
    onPressOutside: onClose,
    inside: () => [menuRef.current],
  });

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      onCloseByKey();
      return;
    }
    const items = enabledItemsOf(menuRef.current);
    const focused = items.findIndex((item) => item === document.activeElement);
    const next = menuItemIndexAfter(e, focused, items.length);
    if (next === null) return;
    e.preventDefault();
    items[next].focus();
  };

  useEffect(() => {
    const menu = menuRef.current;
    (enabledItemsOf(menu)[0] ?? menu)?.focus({ preventScroll: true });
  }, []);

  return (
    <KifuActionMenu
      ref={menuRef}
      label={`${te}手目の操作`}
      place={(size) => keepInViewport(at, size)}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
    >
      <KifuActionItem
        icon={<Trash2 size={16} aria-hidden="true" />}
        danger
        disabled={busy || te === 0}
        onClick={onDelete}
      >
        削除
      </KifuActionItem>
    </KifuActionMenu>
  );
}
