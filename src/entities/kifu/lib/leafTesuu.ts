import type { JKFData } from "@/entities/kifu/model/jkf";
import type { PlannedCursor } from "@/entities/kifu/model/cursor";
import { advanceToLeafWithPlan, planByTe } from "@/entities/kifu/lib/advanceWithPlan";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";

/**
 * 分岐の計画に従って進んだ場合の、最後の手の手数を返す。計画のうち、棋譜に存在しない変化の選択は
 * 無視する。`cursor` が `null` の場合は、本譜の最後の手数を返す。
 *
 * @throws {Error} 盤で再生できない手がある場合、`cursor.tesuu` までの変化の番号が負の値または
 *   整数ではない値の場合、`PLAN_WALK_LIMIT` 手進んでも最後の手に到達しない場合
 */
export function computeLeafTesuu(jkf: JKFData, cursor: PlannedCursor | null): number {
  const player = buildPlayer(jkf, cursor);
  advanceToLeafWithPlan(player, planByTe(cursor?.forkPointers));
  return player.tesuu;
}
