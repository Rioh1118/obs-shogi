export type Platform = "macos" | "windows" | "linux";

/** アプリを実行している OS を、`userAgent` から判定する。macOS と Windows ではない場合は `linux` を返す。 */
export function currentPlatform(): Platform {
  const agent = navigator.userAgent;
  if (/Mac/.test(agent)) return "macos";
  if (/Win/.test(agent)) return "windows";
  return "linux";
}
