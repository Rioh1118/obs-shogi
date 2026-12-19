import { ShogiBoard } from "@/shared/lib/shogi/board";
import type { PreviewData } from "@/entities/position/model/preview";
import { previewFromShogi } from "@/entities/position/lib/buildPreviewData";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";

/**
 * SFEN 文字列から PreviewData を構築する。読めなければ `null` を返す。
 * 再生器を経由せず、SFEN から盤（`ShogiBoard`）を直接作る。
 *
 * **盤を作る前に `stateFromSfen` で形を見る。** 持ち駒の枚数に線形な
 * 処理が画面を止める。SFEN の出どころ（`study_positions.json`、URL の `sfen=`）は
 * どちらも検査を通っていない。`stateFromSfen` が同じ呼び出しを済ませているので、
 * ここまで来た文字列の読み込みは失敗しない。
 */
export function buildPreviewDataFromSfen(sfen: string): PreviewData | null {
  if (!stateFromSfen(sfen)) return null;

  const shogi = ShogiBoard.fromSfen(sfen);
  return previewFromShogi(shogi, 0, "sfen-preview");
}
