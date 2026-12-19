import { isWorkspaceUncovered } from "@/entities/keybinding";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { KIFU_LIST_SELECTOR } from "@/features/kifu-navigation-keys/lib/kifuListMarker";

/** 棋譜の中の移動。`GameControls` の4つのボタンと同じ */
export type KifuNavigation = "start" | "previous" | "next" | "end";

/**
 * 棋譜の一覧の固定のキー。一覧にフォーカスがあるときだけ受ける。
 *
 * **フォーカスがどこにも無いときは受けない。** 押した場所がフォーカスを持てない（候補手や定跡の表の）とき、
 * キーは `body` に届くが、ブラウザはその表を流す。奪うと、表を読もうとして盤が動く
 */
const LIST_KEYS = new Map<string, KifuNavigation>([
  ["ArrowUp", "previous"],
  ["ArrowDown", "next"],
]);

/** 一覧の中にあっても、矢印を自分で使うもの。文字の欄と、付箋のような開いたダイアログ */
const OWN_ARROWS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]';

/**
 * 棋譜の一覧の上で押したキーで、棋譜の中をどう動くか。動かないなら `null`。
 *
 * 一覧の ↑ ↓ は部品の動き（固定のキー）で、修飾キーを押していないときだけ受ける。
 * ← → Home End はレジストリの割り当てで、`useKeybindingReceiver` が受ける（`docs/spec/features/keybindings.md`）
 */
export function listNavigationOf(event: KeyboardEvent): KifuNavigation | null {
  if (event.defaultPrevented || isImeComposing(event) || !isUnmodified(event)) return null;

  const navigation = LIST_KEYS.get(event.key);
  const { target } = event;
  if (!navigation || !(target instanceof Element)) return null;

  if (target.closest(KIFU_LIST_SELECTOR) === null || target.closest(OWN_ARROWS)) return null;
  if (!isWorkspaceUncovered()) return null;

  return navigation;
}
