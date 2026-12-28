import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { normalizeForkPointers, type CursorPath } from "@/entities/kifu/model/cursor";

/**
 * `player` を `path` の位置に移動する。到達できない場合の動作と例外は、`KifuPlayer` の `goto` と
 * 同じである
 */
export function gotoPath(player: KifuPlayer, path: CursorPath): void {
  player.goto(path.tesuu, normalizeForkPointers(path.forkPointers, path.tesuu));
}

function applyCursorToPlayer(player: KifuPlayer, cursor: CursorPath | null) {
  if (!cursor) return;
  gotoPath(player, cursor);
}

/**
 * `cursor` の位置に移動した `KifuPlayer` を返す。`cursor` が `null` の場合は、開始局面になる。
 *
 * `jkf` は複製しない。棋譜を変更する処理（`applyMoveWithBranch`）に渡す場合は、`cloneJkf` で
 * 複製した `jkf` を渡す。
 *
 * 要求した位置に到達しない場合がある。`tesuu` が一致しても、別の手順の位置である場合があるので、
 * `reachedCursor` で判定する。
 *
 * @throws {Error} 盤で再生できない手がある場合、`forkPointers` の `te` の手が手順にない場合、変化の
 *   番号が負の値または整数ではない値の場合
 */
export function buildPlayer(jkf: JKFData, cursor: CursorPath | null): KifuPlayer {
  const player = new KifuPlayer(jkf);
  applyCursorToPlayer(player, cursor);
  return player;
}

/**
 * 本譜の最後の手に移動した `KifuPlayer` を返す。`jkf` は複製しない。
 *
 * @throws {Error} 本譜に、盤で再生できない手がある場合
 */
export function playerAtMainLineEnd(jkf: JKFData): KifuPlayer {
  const player = new KifuPlayer(jkf);
  player.goto(player.getMaxTesuu());
  return player;
}
