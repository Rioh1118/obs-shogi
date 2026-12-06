/**
 * 部品が受ける固定のキーの、受ける条件。
 *
 * **固定のキーは、修飾キーを押していないときだけ受ける**（`docs/spec/features/keybindings.md` の「固定のキー」）。
 * ⌥← や ⌘↓ を部品が取ると、レジストリに足したそのキーが部品の上で効かなくなる。
 */

type Modifiers = Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/** Shift も含めて、修飾キーを1つも押していない */
export function isUnmodified(event: Modifiers): boolean {
  return !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

/**
 * 日本語入力が打鍵を使っている。このキーは変換のためのもので、部品の操作ではない。
 *
 * keyCode 229 も見る。変換を確定するキーで `compositionend` が keydown より先に来ると、
 * keydown の `isComposing` は偽で、keyCode は 229 になる（`research/file-search/web-standards.md` の W5-14）。
 * React の合成イベントは `isComposing` を持たないので、`nativeEvent` を渡す
 */
export function isImeComposing(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}
