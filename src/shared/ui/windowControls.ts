import { currentPlatform } from "@/shared/lib/platform";

/** ウィンドウの操作のボタンの形。`dots` は macOS の左端の丸、`flat` は Windows と Linux の右端のボタン */
export type WindowControlsKind = "dots" | "flat";

export function windowControlsKind(): WindowControlsKind {
  return currentPlatform() === "macos" ? "dots" : "flat";
}
