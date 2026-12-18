import { useCallback } from "react";
import { useFileTreeActions } from "@/entities/file-tree";

/**
 * 「棋譜を作成」で作った棋譜を盤に開き、ツリーでその行を選ぶ。
 *
 * ツリーで棋譜をクリックしたときと同じ経路（`selectNodeByAbsPath`）を通るので、開いていた棋譜は盤から外れる。
 * 作った直後の棋譜は盤に載っていないので、開き直しを省かせない。
 *
 * 作成は読み直しを待ってから返るので、行は見つかる。見つからないのは読み直しが失敗したときで、
 * その失敗は読み直しの側が知らせる
 */
export function useOpenCreatedKifu(): (absPath: string) => void {
  const { selectNodeByAbsPath } = useFileTreeActions();
  return useCallback(
    (absPath: string) => {
      selectNodeByAbsPath(absPath, { forceReopen: true });
    },
    [selectNodeByAbsPath],
  );
}
