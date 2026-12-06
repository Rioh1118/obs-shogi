import type { Platform } from "./keySequence";

/** いま動いている OS。WebView の `userAgent` から読む */
export function currentPlatform(): Platform {
  const agent = navigator.userAgent;
  if (/Mac/.test(agent)) return "macos";
  if (/Win/.test(agent)) return "windows";
  return "linux";
}
