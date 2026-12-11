import { useCallback } from "react";
import { useResetOrientationOnKifuChange } from "@/features/board-orientation";
import { recordStartPov, useGameRecord } from "@/features/game-record";

/**
 * 盤の向きを棋譜ごとに持ち越さないための橋。置き場の理由はここが持つ。
 *
 * 落とす判断は棋譜が無い間も走らないといけないが、盤は棋譜が開いている間しか
 * 描かれない（`AppLayout` が `WelcomeScreen` と切り替える）。盤の中で呼ぶと、
 * 棋譜を閉じた瞬間に盤ごと unmount して落とす者が居なくなり、`?pov=gote` が URL に残る。
 */
export function BoardOrientationBridge() {
  const { record } = useGameRecord();
  const recordPath = record?.holding ? record.absPath : null;
  // 盤は対局が始まりきる前に記録先を開く（ADR-0022）ので、人の席は進行でなく書き手から読む
  const humanSides = record?.holding ? record.humanSides : null;

  // 対局の記録先を開いたときだけ、人が手前になる向きにする（AC-P21）
  const startPovFor = useCallback(
    (path: string | null) => recordStartPov(path, recordPath, humanSides),
    [recordPath, humanSides],
  );
  useResetOrientationOnKifuChange(startPovFor);

  return null;
}
