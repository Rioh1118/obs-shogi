import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { cloneJkf } from "@/entities/kifu/lib/cloneJkf";
import { reachedCursor } from "@/entities/kifu/lib/playerCursor";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";

const KEPT_HEADER = "手合割";

/**
 * 対局の開始局面までの手順だけを含む、記録先の棋譜を作成する。
 *
 * 棋譜の情報は `手合割` だけを引き継いで、コメントと変化は含めない。
 *
 * @throws `cursor` の局面に移動できない場合
 */
export function recordStartJkf(original: JKFData, cursor: CursorPath): JKFData {
  const copy = cloneJkf(original);
  const player = buildPlayer(copy, cursor);
  if (!reachedCursor(player, cursor)) {
    throw new Error(`記録の開始局面に着けない: tesuu=${cursor.tesuu}`);
  }

  const moves: JKFMove[] = [{}];
  for (const entry of player.currentStream.slice(1, player.tesuu + 1)) {
    if (entry.move === undefined) continue;
    moves.push(
      entry.time === undefined ? { move: entry.move } : { move: entry.move, time: entry.time },
    );
  }

  const handicap = copy.header[KEPT_HEADER];
  return {
    header: handicap === undefined ? {} : { [KEPT_HEADER]: handicap },
    ...(copy.initial === undefined ? {} : { initial: copy.initial }),
    moves,
  };
}
