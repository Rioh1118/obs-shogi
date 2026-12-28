import { useCallback } from "react";
import { useFileTreeActions } from "@/entities/file-tree";

/** 作成した棋譜をファイルツリーで選択して、盤に読み込む関数を返す。同じパスの棋譜を読み込み済みの場合も、読み込み直す。 */
export function useOpenCreatedKifu(): (absPath: string) => void {
  const { selectNodeByAbsPath } = useFileTreeActions();
  return useCallback(
    (absPath: string) => {
      selectNodeByAbsPath(absPath, { forceReopen: true });
    },
    [selectNodeByAbsPath],
  );
}
