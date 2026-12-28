import { advanceCurrentLine } from "@/entities/kifu/lib/advanceWithPlan";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { readableCurrentMove } from "@/entities/kifu/lib/readableMove";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

/**
 * `cursor` の局面から先の指し手を、最大 `ply` 手の表記で返す。
 *
 * `cursor` の局面に移動できたかどうかは検査しない。移動できなかった場合は、停止した局面からの指し手を返す。
 */
export function readContinuation(jkf: JKFData, cursor: CursorPath, ply: number): string[] {
  const player = buildPlayer(jkf, cursor);
  const out: string[] = [];

  for (let i = 0; i < ply; i++) {
    if (!advanceCurrentLine(player).moved) break;

    const s = readableCurrentMove(player);
    if (s) out.push(s);
  }

  return out;
}
