import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import {
  cursorKey,
  makeKifuCursor,
  pointsAtSame,
  type CursorPath,
  type KifuCursor,
  type TesuuPointer,
} from "@/entities/kifu/model/cursor";

/**
 * `player` の現在の位置を返す。`KifuCursor` を作成するのは、この関数と、定数の `ROOT_CURSOR`
 * だけである
 */
export function cursorFromPlayer(player: KifuPlayer): KifuCursor {
  const tesuu = player.tesuu;
  return makeKifuCursor(tesuu, player.getForkPointers(tesuu), player.getTesuuPointer(tesuu));
}

/**
 * 移動または編集の前の位置の識別子を返す。`cursor` がある場合は、`player` の現在の位置ではなく、
 * `cursor` の値を返す。
 *
 * 移動の後の `KifuCursor` の `tesuuPointer` と比較して、移動したかどうかを判定する。`cursorKey` が
 * 返す値と比較すると、到達していない位置を、到達した位置と判定する。
 */
export function observedPointerOf(cursor: KifuCursor | null, player: KifuPlayer): TesuuPointer {
  return cursor?.tesuuPointer ?? cursorFromPlayer(player).tesuuPointer;
}

/**
 * `player` が、要求した位置（`path`）に到達したかどうかを返す。途中の手数で停止した場合と、手数が
 * 同じ別の手順に到達した場合は、偽を返す。`path` の `te > tesuu` の選択は比較しない。
 *
 * TODO(#296): `usePositionHitNavigation` が、この関数で、移動した位置を判定する。
 */
export function reachedCursor(player: KifuPlayer, path: CursorPath): boolean {
  return pointsAtSame(cursorFromPlayer(player).tesuuPointer, cursorKey(path));
}
