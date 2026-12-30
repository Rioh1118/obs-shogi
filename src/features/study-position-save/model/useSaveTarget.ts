import { useState } from "react";
import { useGame, type GameContextType } from "@/entities/game";
import { getBaseName } from "@/shared/lib/path";

type SaveTarget = {
  sfen: string;
  /** 棋譜の名前と手数。棋譜の局面ではない場合は `null` */
  placeInKifu: string | null;
};

function boardTargetOf(
  { currentSfen, currentTesuu, trial }: GameContextType["view"],
  loadedAbsPath: string | null,
): SaveTarget | null {
  if (currentSfen === null) return null;
  const ply = `${currentTesuu}手目`;
  const place = loadedAbsPath ? `${getBaseName(loadedAbsPath)} の ${ply}` : ply;
  return { sfen: currentSfen, placeInKifu: trial ? null : place };
}

/**
 * 保存する、盤の局面を返す。
 *
 * マウントした時点の局面に固定する。盤に局面がない場合は、最初に表示した局面に固定する。
 */
export function useSaveTarget(): SaveTarget | null {
  const { state, view } = useGame();
  const [boardTarget, setBoardTarget] = useState(() => boardTargetOf(view, state.loadedAbsPath));

  if (boardTarget === null) {
    const current = boardTargetOf(view, state.loadedAbsPath);
    if (current !== null) setBoardTarget(current);
  }

  return boardTarget;
}
