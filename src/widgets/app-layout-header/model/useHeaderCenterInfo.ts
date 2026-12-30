import { useMemo } from "react";
import { originTurnOf, useGame } from "@/entities/game";
import { getBaseName, stemLength } from "@/shared/lib/path";
import { turnText } from "@/shared/lib/turn";

/** タイトルバーの中央に表示する、盤に表示している棋譜の情報。 */
export type HeaderCenterInfo = {
  /** 盤に棋譜を表示している場合に true である。 */
  hasKifu: boolean;

  fileLabel: string;
  fileTitle: string;

  /** ファイルの名前、対局者、手番、手数の1行。中央の領域の `title` 属性に使用する。棋譜がない場合は「棋譜を選択していません」 */
  tooltip: string;
};

function nameWithoutExtension(path: string) {
  const name = getBaseName(path);
  return name.slice(0, stemLength(name));
}

/** タイトルバーの中央に表示する値を返す。検討盤を表示している間は、検討盤を開始した局面の手番を使用する。 */
export function useHeaderCenterInfo(): HeaderCenterInfo {
  const { state, view } = useGame();
  const { hasKifu, kifu, currentTesuu, totalMoves } = view;
  const currentTurn = view.trial ? originTurnOf(view.trial) : view.currentTurn;
  const { loadedAbsPath } = state;

  return useMemo(() => {
    if (!kifu) {
      const none = "棋譜を選択していません";
      return { hasKifu, fileLabel: none, fileTitle: loadedAbsPath ?? none, tooltip: none };
    }

    const fileLabel = loadedAbsPath ? nameWithoutExtension(loadedAbsPath) : "棋譜";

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
