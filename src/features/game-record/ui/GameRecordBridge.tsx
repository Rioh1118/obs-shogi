import { useEffect, useRef } from "react";
import { useGame } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { useGameRecord } from "@/features/game-record/model/useGameRecord";

/**
 * 記録の書き手が組んだ棋譜を、盤が記録先を開いている間だけ盤に出す。盤は保存しない。
 *
 * `GameProvider` の内側に置くこと（`useGame` を読む）。
 *
 * 盤が記録先を載せ直したとき（`boardSeq` が進んだとき）も出し直す。ディスクから載せた中身は、
 * 書き手がまだ書き終えていない手を持たないことがある。載せ直した盤は棋譜の開始局面に居るので、その回は先端へ着ける。
 */
export function GameRecordBridge() {
  const { record } = useGameRecord();
  const { state, showRecordedJkf } = useGame();

  /** 最後に盤へ出した中身と、そのときの盤の入れ替わりの回数 */
  const shownRef = useRef<{ jkf: JKFData; boardSeq: number } | null>(null);

  const loadedAbsPath = state.loadedAbsPath;
  const boardSeq = state.boardSeq;

  useEffect(() => {
    // 盤が記録先を開いていなければ、盤の側が受けない（`showRecordedJkf` の doc）
    if (record === null || !record.holding || record.absPath === null) return;
    if (loadedAbsPath !== record.absPath) return;

    const shown = shownRef.current;
    if (shown !== null && shown.jkf === record.jkf && shown.boardSeq === boardSeq) return;

    shownRef.current = { jkf: record.jkf, boardSeq };
    showRecordedJkf(record.jkf, record.absPath, shown === null || shown.boardSeq !== boardSeq);
  }, [record, loadedAbsPath, boardSeq, showRecordedJkf]);

  return null;
}
