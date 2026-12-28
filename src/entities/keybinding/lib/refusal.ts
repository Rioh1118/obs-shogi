import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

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

const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const NON_MODAL_DIALOG = '[role="dialog"]:not([aria-modal="true"])';

const PRESSABLE =
  'button, a[href], summary, input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], input[type="radio"], [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"]';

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

export function isImeCode(code: string): boolean {
  return IME_CODES.has(code);
}

/**
 * 日本語入力のキーの場合に真を返す。JIS 配列の半角/全角のキーの `code` は、US 配列の記号のキーと
 * 同じ `Backquote` なので、`key` も判定する
 */
export function isImeKey(event: KeyboardEvent): boolean {
  return IME_KEYS.has(event.key) || isImeCode(event.code);
}

/**
 * 日本語入力の変換中のイベントの場合に真を返す。`composing` には、`compositionstart` から
 * `compositionend` までの間は真を渡す
 */
export function isComposingKey(event: KeyboardEvent, composing: boolean): boolean {
  return composing || isImeComposing(event);
}

function elementOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target : null;
}

export function isInTextFieldOrDialog(target: EventTarget | null): boolean {
  const element = elementOf(target);
  return element !== null && element.closest(`${TEXT_FIELD}, ${NON_MODAL_DIALOG}`) !== null;
}

function typesCharacter(event: KeyboardEvent): boolean {
  if (event.getModifierState?.("AltGraph")) return true;
  return !event.ctrlKey && !event.altKey && !event.metaKey;
}

/**
 * 入力欄またはモーダルではないダイアログの中で、文字の入力か編集になるキーの場合に真を返す。
 * `ownsDialog` が真の場合は、常に偽を返す
 */
export function isTextEditingKey(event: KeyboardEvent, ownsDialog: boolean): boolean {
  if (ownsDialog || /^F([1-9]|1[0-2])$/.test(event.key)) return false;
  if (!isInTextFieldOrDialog(event.target)) return false;
  return typesCharacter(event) || MOVE_AND_DELETE_KEYS.has(event.key);
}

/**
 * フォーカスがボタンなどの要素にあり、その要素を押すキー（修飾キーがない Enter キーと Space キー）
 * の場合に真を返す
 */
export function isPressingKey(event: KeyboardEvent): boolean {
  if (!isUnmodified(event) || (event.key !== "Enter" && event.code !== "Space")) return false;
  return elementOf(event.target)?.closest(PRESSABLE) != null;
}
