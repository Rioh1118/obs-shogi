import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { cloneJkf } from "@/entities/kifu/lib/cloneJkf";
import { reachedCursor } from "@/entities/kifu/lib/playerCursor";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";

/** 元の棋譜から写すヘッダの欄。ほかの欄は別の対局の情報なので写さない（仕様の「中身」） */
const KEPT_HEADER = "手合割";

/**
 * 記録先の棋譜の書き始め。元の棋譜の開始局面と、そこから `cursor` までの、いま選んでいる手順の
 * 指し手を本譜に持つ（`docs/spec/features/game-play.md` の「中身」、AC-P16）。
 *
 * 手は消費時間ごと写し、コメントと分岐は写さない。特殊な手（投了など）も写さない。
 * 終局の手の上から始めさせないのは、開始のダイアログの断り（AC-P9）。
 *
 * ヘッダは `手合割` の欄だけ残す。`手合割` の行は変換器が `initial` から書くので、kif から読んだ棋譜が
 * この欄を持つのは、変換器の知らない手合割（`詰将棋` など）のときだけ。jkf から読んだ棋譜は、知っている手合割でも持ちうる
 *
 * @throws {Error} `cursor` の局面へ着けないとき（実在しない変化、盤上で再生できない手）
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
