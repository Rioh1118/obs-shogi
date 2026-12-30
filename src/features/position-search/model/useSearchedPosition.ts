import { useState } from "react";
import { useGame } from "@/entities/game";

type BoardPosition = { sfen: string; name: string };

function useBoardPosition(): BoardPosition | null {
  const { state, view } = useGame();
  const { currentSfen, trial } = view;
  if (!currentSfen) return null;
  if (trial) return { sfen: currentSfen, name: "検討盤の局面" };

  const tesuu = state.cursor?.tesuu ?? 0;
  return { sfen: currentSfen, name: tesuu === 0 ? "開始局面" : `${tesuu}手目の局面` };
}

/**
 * 検索する局面を返す。`urlSfen` がない場合は、パネルを開いた時点の盤の局面である。
 *
 * 盤の局面が変わっても、`searchBoard` を呼び出すまで、検索する局面を変更しない。盤に局面がない間に開いた場合は、
 * 最初に表示した局面にする。
 */
export function useSearchedPosition(urlSfen: string | undefined) {
  const board = useBoardPosition();
  const [adopted, setAdopted] = useState(board);
  if (adopted === null && board !== null) setAdopted(board);

  const searched = urlSfen === undefined ? adopted : { sfen: urlSfen, name: "課題局面" };

  return {
    /** 検索する局面の SFEN。局面がない場合は `null` */
    queryKey: searched?.sfen ?? null,
    name: searched?.name ?? null,
    /** 盤の局面が、検索した局面から変わったかどうか */
    hasBoardMoved: urlSfen === undefined && board !== null && board.sfen !== adopted?.sfen,
    searchBoard: () => setAdopted(board),
  };
}
