import { normalizeForkPointers, type CursorPath } from "@/entities/kifu/model/cursor";
import type { CursorLite } from "@/shared/api/wire.gen";

/**
 * 索引のカーソルを {@link CursorPath} に変換する。変化の選択は `te` の順に並べ、`tesuu` より後の
 * 選択を除く。索引を作成した後に棋譜が変更されている場合があるので、移動した後に、到達した位置を
 * 確認する。
 */
export function cursorFromLite({ tesuu, forkPointers }: CursorLite): CursorPath {
  return { tesuu, forkPointers: normalizeForkPointers(forkPointers, tesuu) };
}
