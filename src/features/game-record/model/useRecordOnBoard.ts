import { useCallback } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useGameRecord } from "@/features/game-record/model/useGameRecord";

/**
 * 盤が記録先の棋譜を開いているか、と記録先を盤に開く操作。
 *
 * 駒台の脇の時計と対局のタブの2か所が読む。判定をここに1本にするのは、片方の画面だけ直る形を防ぐため。
 */
export function useRecordOnBoard(): {
  /** 書き手が記録先を持っていて、盤がそれを開いているか */
  onBoard: boolean;
  /**
   * 書き手が記録先を持っていて（対局中）、盤が別の棋譜を開いているか。
   * 終局して記録先を盤へ返した後は偽。もう書かないのに「書き続けます」と言わないため
   */
  elsewhere: boolean;
  /** 記録先の棋譜を盤に開く。盤は対局の最後の手に着く（`GameRecordBridge`）。記録先が無ければ何もしない */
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
