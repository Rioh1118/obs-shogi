import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import { buildPlayer, playerAtMainLineEnd } from "@/entities/kifu/lib/buildPlayer";
import { cursorFromPlayer, reachedCursor } from "@/entities/kifu/lib/playerCursor";
import { ROOT_CURSOR, type KifuCursor } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

/**
 * 盤の棋譜を `next` へ入れ替えたときに、盤が着く位置を返す。どちらかの棋譜を組めなければ `null`。
 *
 * - `followTip` が真か、入れ替える前の盤が本譜の最後の手に居たなら、新しい本譜の最後の手
 * - それ以外は、入れ替える前と同じ手順の位置。その位置が新しい棋譜に無ければ、新しい本譜の最後の手
 */
export function cursorOnReplacedKifu(
  before: { jkf: JKFData; cursor: KifuCursor | null },
  next: JKFData,
  followTip: boolean,
): KifuCursor | null {
  try {
    const current = before.cursor ?? ROOT_CURSOR;
    if (followTip || isAtMainLineTip(buildPlayer(before.jkf, current))) {
      return mainLineTipOf(next);
    }

    const stayed = buildPlayer(next, current);
    return reachedCursor(stayed, current) ? cursorFromPlayer(stayed) : mainLineTipOf(next);
  } catch {
    return null;
  }
}

function isAtMainLineTip(player: KifuPlayer): boolean {
  return player.getForkPointers(player.tesuu).length === 0 && player.tesuu === player.getMaxTesuu();
}

function mainLineTipOf(jkf: JKFData): KifuCursor {
  return cursorFromPlayer(playerAtMainLineEnd(jkf));
}
