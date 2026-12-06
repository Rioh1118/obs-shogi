import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

/**
 * レジストリの割り当てを受けない条件のうち、押したキーとフォーカスの場所で決まるもの。
 *
 * 条件の正本は `docs/spec/features/keybindings.md` の「受けない条件」。番号はそこに揃える。
 * 受ける場所が効いているか（7）と、操作ができる状態かは、`useKeybindingReceiver` が見る
 */

/** 日本語入力の値（W5-30）。`code` だけでは US 配列の「`」と見分けられない半角/全角も、こちらで拾う */
const IME_KEYS = new Set([
  "Eisu",
  "KanjiMode",
  "Zenkaku",
  "Hankaku",
  "ZenkakuHankaku",
  "Hiragana",
  "Katakana",
  "HiraganaKatakana",
  "Romaji",
  "Alphanumeric",
  "Convert",
  "NonConvert",
  "KanaMode",
  "Process",
]);

/** 日本語入力のキーの位置（W5-29） */
const IME_CODES = new Set([
  "Lang1",
  "Lang2",
  "Lang3",
  "Lang4",
  "Lang5",
  "Convert",
  "NonConvert",
  "KanaMode",
]);

/** 文字の欄。`contenteditable="false"` は編集できないので含めない */
const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** 付箋とエンジンの状態の詳細。モーダル（`aria-modal="true"`）は含めない */
const NON_MODAL_DIALOG = '[role="dialog"]:not([aria-modal="true"])';

/** 押すもの */
const PRESSABLE =
  'button, a[href], summary, input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], input[type="radio"], [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"]';

/** 文字の欄で、修飾キーを足すと行や語の単位で動かし消すキー */
export const MOVE_AND_DELETE_KEYS: ReadonlySet<string> = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Backspace",
  "Delete",
]);

/** 日本語入力のキーの位置か。ファイルに `[Lang1]` と書いた件を、割り当てられないキーとして断るのにも使う */
export function isImeCode(code: string): boolean {
  return IME_CODES.has(code);
}

/** 日本語入力のキーか。割り当てられないキーなので、照合する前に除く */
export function isImeKey(event: KeyboardEvent): boolean {
  return IME_KEYS.has(event.key) || isImeCode(event.code);
}

/** 3: 日本語入力の変換中。`composing` は `useKeybindingReceiver` が `compositionstart` から `compositionend` まで見張った値 */
export function isComposingKey(event: KeyboardEvent, composing: boolean): boolean {
  return composing || isImeComposing(event);
}

function elementOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target : null;
}

/** 5 の場所。文字の欄か、付箋とエンジンの状態の詳細の中 */
export function isInTextFieldOrDialog(target: EventTarget | null): boolean {
  const element = elementOf(target);
  return element !== null && element.closest(`${TEXT_FIELD}, ${NON_MODAL_DIALOG}`) !== null;
}

/** 修飾キーが無いか Shift だけ。AltGr で文字を打つ配列（Windows と Linux）も文字として扱う */
function typesCharacter(event: KeyboardEvent): boolean {
  if (event.getModifierState?.("AltGraph")) return true;
  return !event.ctrlKey && !event.altKey && !event.metaKey;
}

/**
 * 5: 文字の欄か付箋の中で、文字か編集になるキー。F1〜F12 は文字を入れないので当たらない。
 * 付箋自身の操作（受ける場所が `commentNote`）は `ownsDialog` で除く
 */
export function isTextEditingKey(event: KeyboardEvent, ownsDialog: boolean): boolean {
  if (ownsDialog || /^F([1-9]|1[0-2])$/.test(event.key)) return false;
  if (!isInTextFieldOrDialog(event.target)) return false;
  return typesCharacter(event) || MOVE_AND_DELETE_KEYS.has(event.key);
}

/** 6: 押すものの上で、修飾キーの無い Enter か Space。押すもののほうが受ける */
export function isPressingKey(event: KeyboardEvent): boolean {
  if (!isUnmodified(event) || (event.key !== "Enter" && event.code !== "Space")) return false;
  return elementOf(event.target)?.closest(PRESSABLE) != null;
}
