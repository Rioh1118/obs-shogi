import { useState } from "react";
import { useGame, type GameContextType } from "@/entities/game";
import { getBaseName } from "@/shared/lib/path";

type SaveTarget = {
  sfen: string;
  /** 棋譜の中の位置。棋譜の局面ではない場合は `null` */
  placeInKifu: { tesuu: number; fileName: string | null } | null;
};

function boardTargetOf(
  { currentSfen, currentTesuu, trial }: GameContextType["view"],
  loadedAbsPath: string | null,
): SaveTarget | null {
  if (currentSfen === null) return null;
  const fileName = loadedAbsPath ? getBaseName(loadedAbsPath) : null;
  return { sfen: currentSfen, placeInKifu: trial ? null : { tesuu: currentTesuu, fileName } };
}

/**
 * 保存する局面を返す。`urlSfen` がない場合は、盤の局面である。
 *
 * 盤の局面は、マウントした時点の局面に固定する。盤に局面がない場合は、最初に表示した局面に固定する。
 */
export function useSaveTarget(urlSfen: string | undefined): SaveTarget | null {
  const { state, view } = useGame();
  const [boardTarget, setBoardTarget] = useState(() => boardTargetOf(view, state.loadedAbsPath));

  if (boardTarget === null) {
    const current = boardTargetOf(view, state.loadedAbsPath);
    if (current !== null) setBoardTarget(current);
  }

  return urlSfen === undefined ? boardTarget : { sfen: urlSfen, placeInKifu: null };
}
