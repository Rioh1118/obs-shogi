import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import { buildPlayer, playerAtMainLineEnd } from "@/entities/kifu/lib/buildPlayer";
import { cursorFromPlayer, reachedCursor } from "@/entities/kifu/lib/playerCursor";
import { ROOT_CURSOR, type KifuCursor } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

/**
 * 盤の棋譜を `next` に置き換えた後の位置を返す。
 *
 * - `followTip` が真の場合と、置き換える前の位置が本譜の最後の手の場合は、`next` の本譜の最後の手
 * - その他の場合は、置き換える前と同じ位置。`next` で到達できない場合は、`next` の本譜の最後の手
 *
 * どちらかの棋譜に、盤で再生できない手などがあり、位置を決定できない場合は、`null` を返す。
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
