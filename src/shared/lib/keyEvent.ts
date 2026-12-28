type Modifiers = Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

export function isUnmodified(event: Modifiers): boolean {
  return !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

/**
 * 日本語入力の変換に使用されているキーかどうかを返す。React のイベントでは `nativeEvent` を渡す。
 *
 * ブラウザは、変換を確定するキーの `keydown` を、`compositionend` より後に発行する場合がある。その場合は
 * `isComposing` が偽で、`keyCode` が 229 になる。
 */
export function isImeComposing(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}
