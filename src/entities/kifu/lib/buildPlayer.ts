import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { normalizeForkPointers, type CursorPath } from "@/entities/kifu/model/cursor";

/**
 * `player` を `path` の局面まで動かす
 *
 * `goto` は届かないときに throw せず、進めるところで黙って止まる。
 * `forkAndForward` の返り値も見ないので、実在しない変化は黙って捨て、そこまでに降りた線を進む。
 *
 * @throws {Error} 盤上で再生できない手に当たったとき、
 *   `forkPointers` が手の無い te を指しているとき、`forkIndex` が負・非整数のとき
 */
export function gotoPath(player: KifuPlayer, path: CursorPath): void {
  player.goto(path.tesuu, normalizeForkPointers(path.forkPointers, path.tesuu));
}

function applyCursorToPlayer(player: KifuPlayer, cursor: CursorPath | null) {
  if (!cursor) return;
  gotoPath(player, cursor);
}

/**
 * JKF とカーソルから再生済みの player を作る
 *
 * `jkf` は複製されない。読むだけなら1つの JKF を複数の player が共有してよい
 * （`KifuPlayer` は棋譜を書かず、盤は player ごとに持つ）。
 * **棋譜を書き換える操作を通すなら複製を渡すこと。** `applyMoveWithBranch` のように
 * `player.kifu` を直に編集するものがそれに当たる。
 *
 * 要求した局面に着くとは限らない。ずれ方は2つある。
 *
 * - `goto` は届かなければ進めるところで黙って止まる（`tesuu` がずれる）
 * - `goto` は `forkAndForward` の返り値を見ないので、実在しない変化は黙って捨てられ、
 *   要求した `tesuu` ちょうどで別の線に着く（`tesuu` は一致する）
 *
 * したがって `tesuu` の比較では後者を検出できない。一致を要求する側は
 * `reachedCursor(player, cursor)`（`playerCursor.ts`）を通す。
 *
 * @throws {Error} 盤上で再生できない手に当たったとき、`forkPointers` が手の無い te を
 *   指しているとき、`forkIndex` が負・非整数のとき（その番号の変化が無い）。
 *   レンダ中に呼ぶなら呼び出し側で捕まえること（捕まえないと画面が落ちる）
 */
export function buildPlayer(jkf: JKFData, cursor: CursorPath | null): KifuPlayer {
  const player = new KifuPlayer(jkf);
  applyCursorToPlayer(player, cursor);
  return player;
}

/**
 * JKF から、本譜の最後の手まで進めた player を作る。`jkf` は複製されない（`buildPlayer` と同じ）。
 *
 * @throws {Error} 本譜に盤上で再生できない手があるとき
 */
export function playerAtMainLineEnd(jkf: JKFData): KifuPlayer {
  const player = new KifuPlayer(jkf);
  player.goto(player.getMaxTesuu());
  return player;
}
