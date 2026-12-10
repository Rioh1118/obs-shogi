import { useCallback } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useGameRecord } from "./useGameRecord";

/**
 * 盤が記録先の棋譜を開いているか、と記録先を盤に開く操作。
 *
 * 対局の行と対局のタブの2か所が読む。判定をここに1本にするのは、片方の画面だけ直る形を防ぐため
 * （ADR-0011 決定2）。
 */
export function useRecordOnBoard(): {
  /** 記録先の棋譜があり、盤が別の棋譜を開いているか */
  elsewhere: boolean;
  /** 記録先の棋譜を盤に開く。盤は対局の最後の手に着く（`GameRecordBridge`）。記録先が無ければ何もしない */
  openRecord: () => void;
} {
  const { record } = useGameRecord();
  const loadedAbsPath = useLoadedKifuPath();
  const { selectNodeByAbsPath } = useFileTree();

  const absPath = record?.absPath ?? null;
  const elsewhere = absPath !== null && loadedAbsPath !== absPath;

  const openRecord = useCallback(() => {
    if (absPath !== null) selectNodeByAbsPath(absPath, { forceReopen: false });
  }, [absPath, selectNodeByAbsPath]);

  return { elsewhere, openRecord };
}
