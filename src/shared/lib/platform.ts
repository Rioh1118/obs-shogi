/** アプリが動いている OS。キーの読み方とウィンドウのボタンの並びが分かれる */
export type Platform = "macos" | "windows" | "linux";

/** いま動いている OS。WebView の `userAgent` から読む */
export function currentPlatform(): Platform {
  const agent = navigator.userAgent;
  if (/Mac/.test(agent)) return "macos";
  if (/Win/.test(agent)) return "windows";
  return "linux";
}
