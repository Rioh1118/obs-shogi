import { isUnmodified } from "@/shared/lib/keyEvent";

type MenuKeyEvent = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/**
 * 行の右クリックのメニューをキーで開くキーか。Shift+F10 とメニューキー。
 *
 * ブラウザが `contextmenu` を起こすのを待たない。macOS の Tauri（WebKit）は Shift+F10 で起こさない。
 * Playwright の WebKit は、どちらのキーでも起こさない。
 */
export function opensRowMenu(e: MenuKeyEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key === "F10") return e.shiftKey;
  return e.key === "ContextMenu" && !e.shiftKey;
}

/**
 * メニューの中で、押したキーの後にフォーカスを置く項目の位置。メニューの中を動くキーでなければ `null`。
 *
 * ↑↓ は端で反対の端へ回る（APG の Menu の「Down Arrow」「Up Arrow」）。
 * `current` と `count` は押せる項目だけで数える。押せない項目へは止まらない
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
