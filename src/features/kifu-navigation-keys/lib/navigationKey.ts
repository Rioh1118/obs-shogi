import { isWorkspaceUncovered } from "@/entities/keybinding";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { KIFU_LIST_SELECTOR } from "@/features/kifu-navigation-keys/lib/kifuListMarker";

export type KifuNavigation = "start" | "previous" | "next" | "end";

const LIST_KEYS = new Map<string, KifuNavigation>([
  ["ArrowUp", "previous"],
  ["ArrowDown", "next"],
]);

const OWN_ARROWS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]';

/** 指し手の一覧にフォーカスがある場合の矢印キーを、棋譜の移動に変換する。移動しないキーの場合は `null` を返す。 */
export function listNavigationOf(event: KeyboardEvent): KifuNavigation | null {
  if (event.defaultPrevented || isImeComposing(event) || !isUnmodified(event)) return null;

  const navigation = LIST_KEYS.get(event.key);
  const { target } = event;
  if (!navigation || !(target instanceof Element)) return null;

  if (target.closest(KIFU_LIST_SELECTOR) === null || target.closest(OWN_ARROWS)) return null;
  if (!isWorkspaceUncovered()) return null;

  return navigation;
}
