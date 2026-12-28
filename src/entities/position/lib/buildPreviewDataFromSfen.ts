import { ShogiBoard } from "@/shared/lib/shogi/board";
import type { PreviewData } from "@/entities/position/model/preview";
import { previewFromShogi } from "@/entities/position/lib/buildPreviewData";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";

/**
 * SFEN から、プレビューに表示する局面を作成する。`stateFromSfen` が読み取れない SFEN の場合は
 * `null` を返す。`tesuu` は SFEN の手数ではなく、常に0である。
 */
export function buildPreviewDataFromSfen(sfen: string): PreviewData | null {
  if (!stateFromSfen(sfen)) return null;

  const shogi = ShogiBoard.fromSfen(sfen);
  return previewFromShogi(shogi, 0, "sfen-preview");
}
