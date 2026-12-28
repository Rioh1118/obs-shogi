import { useEffect, useRef } from "react";
import { useGame } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { useGameRecord } from "@/features/game-record/model/useGameRecord";

/** 盤に記録先の棋譜を表示している間、記録に追加した指し手を盤に反映する。`GameProvider` の中に配置する。 */
export function GameRecordBridge() {
  const { record } = useGameRecord();
  const { state, showRecordedJkf } = useGame();

  const shownRef = useRef<{ jkf: JKFData; boardSeq: number } | null>(null);

  const loadedAbsPath = state.loadedAbsPath;
  const boardSeq = state.boardSeq;

  useEffect(() => {
    if (record === null || !record.holding || record.absPath === null) return;
    if (loadedAbsPath !== record.absPath) return;

    const shown = shownRef.current;
    if (shown !== null && shown.jkf === record.jkf && shown.boardSeq === boardSeq) return;

    shownRef.current = { jkf: record.jkf, boardSeq };
    showRecordedJkf(record.jkf, record.absPath, shown === null || shown.boardSeq !== boardSeq);
  }, [record, loadedAbsPath, boardSeq, showRecordedJkf]);

  return null;
}
