import { isUnmodified } from "@/shared/lib/keyEvent";

type MenuKeyEvent = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/**
 * 行のメニューを開くキー（Shift+F10 とメニューキー）かどうかを返す。
 *
 * macOS の WebKit は、Shift+F10 で `contextmenu` のイベントを発行しない。
 */
export function opensRowMenu(e: MenuKeyEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key === "F10") return e.shiftKey;
  return e.key === "ContextMenu" && !e.shiftKey;
}

/**
 * 矢印キー、Home、End の後にフォーカスする項目の位置を返す。他のキーでは `null` を返す。
 *
 * @param current 選択できる項目だけで数えた、現在の位置。フォーカスがない場合は負の値
 * @param count 選択できる項目の数
 */
export function menuItemIndexAfter(e: MenuKeyEvent, current: number, count: number): number | null {
  if (count === 0 || !isUnmodified(e)) return null;
  switch (e.key) {
    case "ArrowDown":
      return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp":
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
