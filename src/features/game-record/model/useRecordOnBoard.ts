import { useCallback } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useGameRecord } from "@/features/game-record/model/useGameRecord";

export function useRecordOnBoard(): {
  /** 記録中の棋譜を、盤に表示しているかどうか */
  onBoard: boolean;
  /** 記録中の棋譜があり、盤に別の棋譜を表示しているかどうか */
  elsewhere: boolean;
  /** 記録先の棋譜を盤に表示する。記録先がない場合は、何も実行しない */
  openRecord: () => void;
} {
  const { record } = useGameRecord();
  const loadedAbsPath = useLoadedKifuPath();
  const { selectNodeByAbsPath } = useFileTree();

  const absPath = record?.absPath ?? null;
  const holding = record?.holding === true && absPath !== null;
  const onBoard = holding && loadedAbsPath === absPath;
  const elsewhere = holding && loadedAbsPath !== absPath;

  const openRecord = useCallback(() => {
    if (absPath !== null) selectNodeByAbsPath(absPath, { forceReopen: false });
  }, [absPath, selectNodeByAbsPath]);

  return { onBoard, elsewhere, openRecord };
}
