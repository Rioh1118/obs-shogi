import { useMemo } from "react";
import { turnText } from "@/shared/lib/turn";
import { originTurnOf, useGame } from "@/entities/game";

/** タイトルバーの中央に表示する、盤に表示している棋譜の情報。 */
export type HeaderCenterInfo = {
  /** 盤に棋譜を表示している場合に true である。 */
  hasKifu: boolean;

  fileLabel: string;
  fileTitle: string;

  /** ファイルの名前、対局者、手番、手数の1行。中央の領域の `title` 属性に使用する。棋譜がない場合は「ファイル未選択」 */
  tooltip: string;
};

function basename(path: string) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function stripExt(name: string) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}

export function useHeaderCenterInfo(): HeaderCenterInfo {
  const { state, view } = useGame();
  const { hasKifu, kifu, currentTesuu, totalMoves } = view;
  const currentTurn = view.trial ? originTurnOf(view.trial) : view.currentTurn;
  const { loadedAbsPath } = state;

  return useMemo(() => {
    if (!kifu) {
      const none = "ファイル未選択";
      return { hasKifu, fileLabel: none, fileTitle: loadedAbsPath ?? none, tooltip: none };
    }

    const fileLabel = loadedAbsPath ? stripExt(basename(loadedAbsPath)) : "棋譜";

    const { sente, gote } = kifu.playerNames();
    const players =
      sente || gote ? `先手 ${sente ?? "（不明）"} / 後手 ${gote ?? "（不明）"}` : "棋譜表示中";

    return {
      hasKifu,
      fileLabel,
      fileTitle: loadedAbsPath ?? fileLabel,
      tooltip: `${fileLabel} — ${players} — ${turnText(currentTurn)} ${currentTesuu}/${totalMoves}`,
    };
  }, [hasKifu, loadedAbsPath, kifu, currentTurn, currentTesuu, totalMoves]);
}
