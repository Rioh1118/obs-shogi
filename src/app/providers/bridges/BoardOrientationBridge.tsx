import { useCallback } from "react";
import { useResetOrientationOnKifuChange } from "@/features/board-orientation";
import { recordStartPov, useGameRecord } from "@/features/game-record";

/** 棋譜を閉じた時点でも `pov` を変更するので、棋譜を閉じてもアンマウントされない位置に配置する必要がある。 */
export function BoardOrientationBridge() {
  const { record } = useGameRecord();
  const recordPath = record?.holding ? record.absPath : null;
  const humanSides = record?.holding ? record.humanSides : null;

  const startPovFor = useCallback(
    (path: string | null) => recordStartPov(path, recordPath, humanSides),
    [recordPath, humanSides],
  );
  useResetOrientationOnKifuChange(startPovFor);

  return null;
}
