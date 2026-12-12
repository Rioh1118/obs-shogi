/**
 * 文字を打てる欄。ここでの右クリックは、コピー・貼り付けのために WebView の既定のメニューを残す。
 * `checkbox` などの input は文字を打てず、既定のメニューも頁のメニュー（読み直しを含む）になるので外す
 */
const TEXT_ENTRY = [
  "textarea",
  "input:not([type])",
  ...["text", "search", "email", "url", "tel", "password", "number"].map(
    (t) => `input[type="${t}"]`,
  ),
  '[contenteditable]:not([contenteditable="false"])',
].join(", ");

/**
 * 文字の欄の外で、WebView の既定の右クリックのメニューを出さない。外す関数を返す。
 *
 * Windows（WebView2）と Linux（WebKitGTK）の既定のメニューには読み直しがあり、押すと開いている棋譜と
 * 保存していない入力が消える（`docs/spec/screens/app-layout.md` の「右クリック」）。
 * キャプチャで既定の動作を止めるだけで、伝わりは止めない。要素ごとの右クリックの受け手には今までどおり届く
 */
export function blockDefaultContextMenu(target: Window): () => void {
  const onContextMenu = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(TEXT_ENTRY)) return;
    event.preventDefault();
  };
  target.addEventListener("contextmenu", onContextMenu, { capture: true });
  return () => target.removeEventListener("contextmenu", onContextMenu, { capture: true });
}
