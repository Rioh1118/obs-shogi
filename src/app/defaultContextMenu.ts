const TEXT_ENTRY = [
  "textarea",
  "input:not([type])",
  ...["text", "search", "email", "url", "tel", "password", "number"].map(
    (t) => `input[type="${t}"]`,
  ),
  '[contenteditable]:not([contenteditable="false"])',
].join(", ");

/** 文字の入力欄の外で、WebView の既定のメニューを表示しないようにする。リスナーを解除する関数を返す。 */
export function blockDefaultContextMenu(target: Window): () => void {
  const onContextMenu = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(TEXT_ENTRY)) return;
    event.preventDefault();
  };
  target.addEventListener("contextmenu", onContextMenu, { capture: true });
  return () => target.removeEventListener("contextmenu", onContextMenu, { capture: true });
}
