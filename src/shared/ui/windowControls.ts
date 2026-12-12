import { currentPlatform } from "@/shared/lib/platform";

/**
 * ウィンドウのボタンの形。帯の左端に並ぶ丸（macOS）か、右端に並ぶ平たいボタン（Windows・Linux）か。
 */
export type WindowControlsKind = "dots" | "flat";

/** いま動いている OS で使う、ウィンドウのボタンの形 */
export function windowControlsKind(): WindowControlsKind {
  return currentPlatform() === "macos" ? "dots" : "flat";
}
